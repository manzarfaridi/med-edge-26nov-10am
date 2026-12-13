# Buyer side of "Contact rep" and "Request via distributor" (product page, /api/products/{id}/...).
# Only for logged-in buyers who are KYC-verified AND have full access (Pro, or every paid plan hidden by the admin),
# so the admin's Pro on/off switch controls these buttons exactly like the rest of the full product page.
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pymongo import ReturnDocument

from auth import get_current_user, has_full_access
from catalog import get_live_product_or_404
from database import db
from models import ContactRepIn, Distributor, Order, Product, RequestDistributorIn, Rep, User, history_event, net_price, now_iso
from ratelimit import rate_limit
from routes_orders import next_reference_no
from territory import match_distributor

router = APIRouter(prefix="/api")


async def _require_buyer(user: User) -> None:
    """KYC-verified buyers with full access only. (An unverified Pro member is not enough.)"""
    if user.role not in ("free_user", "pro_user") or user.kyc_status != "verified" or not await has_full_access(user):
        raise HTTPException(status_code=403, detail="Contacting a company needs a KYC-verified Med-Edge Pro account")


async def _active_company(product: Product) -> Optional[dict]:
    if not product.company_id or not ObjectId.is_valid(product.company_id):
        return None
    return await db.companies.find_one({"_id": ObjectId(product.company_id), "status": "active"})


async def resolve_rep(company_id: str, pin: str) -> Optional[Rep]:
    """The company's ACTIVE representative whose territory has the longest prefix match for this PIN."""
    rules = [(prefix, str(d["_id"])) async for d in db.reps.find({"company_id": company_id, "status": "active", "territories.0": {"$exists": True}},
                                                                {"territories": 1}) for prefix in d["territories"]]
    owner = match_distributor(pin, rules)
    doc = await db.reps.find_one({"_id": ObjectId(owner), "company_id": company_id}) if owner else None
    return Rep.from_mongo(doc) if doc else None


async def resolve_company_distributor(company_id: str, pin: str) -> Optional[Distributor]:
    """The distributor THIS company authorised for this PIN (longest prefix). Never falls back to the portal-wide territories."""
    rules = [(prefix, d["distributor_id"]) async for d in db.authorisations.find({"company_id": company_id, "status": "active"}) for prefix in d["territories"]]
    owner = match_distributor(pin, rules)
    doc = await db.distributors.find_one({"_id": ObjectId(owner), "status": "active"}) if owner and ObjectId.is_valid(owner) else None
    return Distributor.from_mongo(doc) if doc else None


async def _next_rep_reference() -> str:
    counter = await db.counters.find_one_and_update({"_id": "rep_lead_ref"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return f"REP-{1000 + counter['seq']}"


@router.get("/products/{product_id}/contacts", dependencies=[Depends(rate_limit("contacts", 60, 60))])
async def product_contacts(product_id: str, pin: str = Query(..., pattern=r"^[1-9][0-9]{5}$"), user: User = Depends(get_current_user)):
    await _require_buyer(user)
    product = await get_live_product_or_404(product_id)
    company = await _active_company(product)
    if not company:
        return {"company": None, "rep": None, "distributor": None}
    rep, dist = await resolve_rep(str(company["_id"]), pin), await resolve_company_distributor(str(company["_id"]), pin)
    return {"company": company["name"],
            "rep": {"name": rep.name, "designation": rep.designation, "region": rep.region, "photo_url": rep.photo_url,
                    "whatsapp": rep.whatsapp, "phone": rep.phone} if rep else None,
            "distributor": {"name": dist.name} if dist else None}  # the distributor's number is only given once a request is saved


@router.post("/products/{product_id}/contact-rep", status_code=201, dependencies=[Depends(rate_limit("contact-rep", 10, 600))])
async def contact_rep(product_id: str, body: ContactRepIn, user: User = Depends(get_current_user)):
    """Saves the enquiry BEFORE WhatsApp opens, so the company and admin always have a record of it."""
    await _require_buyer(user)
    product = await get_live_product_or_404(product_id)
    company = await _active_company(product)
    if not company:
        raise HTTPException(status_code=404, detail="This company has not joined the contact service yet")
    rep = await resolve_rep(str(company["_id"]), body.pin)
    if not rep:
        raise HTTPException(status_code=409, detail=f"No representative of {company['name']} covers PIN {body.pin} yet. Try the distributor option or contact Med-Edge.")
    now = now_iso()
    lead = {"reference": await _next_rep_reference(), "company_id": str(company["_id"]), "company_name": company["name"],
            "rep_id": rep.id, "rep_name": rep.name, "product_id": product.id, "product_name": product.product_name,
            "buyer_id": user.id, "buyer_name": user.full_name, "clinic_or_firm_name": user.clinic_or_firm_name or user.full_name,
            "city": body.city, "phone": user.phone, "delivery_pin_code": body.pin, "message": body.message,
            "lead_status": "new", "lead_note": "", "routed_at": now, "first_response_at": None, "created_at": now,
            "reminder_count": 0, "lead_history": [history_event("Buyer", "created", f"Asked {rep.name} about {product.product_name} (PIN {body.pin})"),
                                                  history_event("System", "routed", f"Sent to {rep.name} (territory match)")]}
    res = await db.rep_leads.insert_one(lead)
    return {"id": str(res.inserted_id), "reference": lead["reference"], "rep": {"name": rep.name, "whatsapp": rep.whatsapp, "phone": rep.phone},
            "product_name": product.product_name, "company": company["name"]}


@router.post("/products/{product_id}/request-distributor", status_code=201, dependencies=[Depends(rate_limit("request-distributor", 10, 600))])
async def request_distributor(product_id: str, body: RequestDistributorIn, user: User = Depends(get_current_user)):
    """A one-product quote request to the distributor THIS company authorised for the buyer's PIN. Saved before WhatsApp opens."""
    await _require_buyer(user)
    product = await get_live_product_or_404(product_id)
    company = await _active_company(product)
    if not company:
        raise HTTPException(status_code=404, detail="This company has not joined the contact service yet")
    dist = await resolve_company_distributor(str(company["_id"]), body.pin)
    if not dist:
        raise HTTPException(status_code=409, detail=f"{company['name']} has no authorised distributor for PIN {body.pin} yet. Try contacting the representative.")
    unit = net_price(product)
    item = {"product_id": product.id, "product_name": product.product_name, "company_name": product.company_name,
            "sub_category": product.sub_category, "quantity": body.quantity, "unit_price": unit, "subtotal": round(unit * body.quantity, 2)}
    order = Order(order_reference_no=await next_reference_no(), user_id=user.id, buyer_name=user.full_name,
                  clinic_or_firm_name=user.clinic_or_firm_name or user.full_name, city=body.city, phone=user.phone,
                  delivery_pin_code=body.pin, routing_status="routed", distributor_id=dist.id, distributor_name=dist.name,
                  notes=body.notes, items_json=[item], total_quantity=body.quantity, total_amount=item["subtotal"],
                  company_id=str(company["_id"]), source="company_request")
    order.routed_at = now_iso()
    order.lead_history = [history_event("Buyer", "created", f"Asked for {product.product_name} x {body.quantity} via {company['name']}'s distributor (PIN {body.pin})"),
                          history_event("System", "routed", f"Sent to {dist.name} (authorised by {company['name']})")]
    res = await db.orders_ledger.insert_one(order.to_mongo())
    return {"id": str(res.inserted_id), "order_reference_no": order.order_reference_no,
            "distributor": {"id": dist.id, "name": dist.name, "whatsapp_number": dist.whatsapp_number}, "company": company["name"]}
