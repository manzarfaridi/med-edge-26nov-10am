# Distributor panel API (role == 'distributor'). A distributor sees ONLY the orders routed to them,
# without any prices, and can move each lead through contacted -> quoted -> won / lost.
# Every change is written to the lead's history so the admin can audit it.
import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pymongo import ReturnDocument

from auth import get_current_user
from catalog import get_settings, page_meta, parse_object_id
from database import db
from models import Distributor, LeadStatusIn, Order, User, history_event, now_iso

router = APIRouter(prefix="/api/distributor")


async def require_distributor(user: User = Depends(get_current_user)) -> Distributor:
    """The distributor behind the logged-in account. Inactive distributors are locked out."""
    if user.role != "distributor" or not user.distributor_id:
        raise HTTPException(status_code=403, detail="Distributor access only")
    doc = await db.distributors.find_one({"_id": parse_object_id(user.distributor_id, "Distributor")})
    if not doc:
        raise HTTPException(status_code=403, detail="This distributor account no longer exists")
    dist = Distributor.from_mongo(doc)
    if dist.status != "active":
        raise HTTPException(status_code=403, detail="This distributor account is inactive. Please contact Med-Edge.")
    return dist


def lead_out(order: Order, buyer_kyc_verified: bool) -> dict:
    """What a distributor may see of an order: buyer contact, items and quantities. No prices."""
    return {
        "id": order.id, "order_reference_no": order.order_reference_no, "created_at": order.created_at,
        "routed_at": order.routed_at, "buyer_name": order.buyer_name, "clinic_or_firm_name": order.clinic_or_firm_name,
        "city": order.city, "delivery_pin_code": order.delivery_pin_code, "phone": order.phone, "notes": order.notes,
        "items": [{"product_name": i.get("product_name", ""), "company_name": i.get("company_name", ""),
                   "sub_category": i.get("sub_category", ""), "quantity": i.get("quantity", 0)} for i in order.items_json],
        "total_quantity": order.total_quantity, "lead_status": order.lead_status, "lead_note": order.lead_note,
        "first_response_at": order.first_response_at, "history": order.lead_history,
        "buyer_kyc_verified": buyer_kyc_verified,
    }


async def _kyc_verified_ids(orders: list[Order]) -> set[str]:
    ids = [parse_object_id(o.user_id) for o in orders if o.user_id]
    if not ids:
        return set()
    return {str(u["_id"]) async for u in db.users.find({"_id": {"$in": ids}, "kyc_status": "verified"}, {"_id": 1})}


@router.get("/me")
async def me(dist: Distributor = Depends(require_distributor)):
    settings = await get_settings()
    return {"id": dist.id, "name": dist.name, "territories": dist.territories, "whatsapp_number": dist.whatsapp_number,
            "response_deadline_hours": settings.lead_response_hours}


@router.get("/leads")
async def list_leads(status: Optional[Literal["new", "contacted", "quoted", "won", "lost"]] = None,
                     q: Optional[str] = Query(None, max_length=60),
                     page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
                     dist: Distributor = Depends(require_distributor)):
    base = {"distributor_id": dist.id, "routing_status": "routed"}
    filt = dict(base)
    if status:
        # orders saved before lead tracking existed have no lead_status: they count as "new"
        filt["lead_status"] = {"$in": ["new", None]} if status == "new" else status
    if q:
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{"order_reference_no": rx}, {"buyer_name": rx}, {"clinic_or_firm_name": rx}, {"city": rx},
                       {"delivery_pin_code": rx}, {"phone": rx}]
    total = await db.orders_ledger.count_documents(filt)
    docs = await db.orders_ledger.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    orders = [Order.from_mongo(d) for d in docs]
    verified = await _kyc_verified_ids(orders)
    counts = {s: 0 for s in ("new", "contacted", "quoted", "won", "lost")}
    async for g in db.orders_ledger.aggregate([{"$match": base}, {"$group": {"_id": "$lead_status", "n": {"$sum": 1}}}]):
        counts[g["_id"] if g["_id"] in counts else "new"] += g["n"]
    return {"items": [lead_out(o, bool(o.user_id and o.user_id in verified)) for o in orders],
            "counts": counts, **page_meta(total, page, page_size)}


@router.post("/leads/{order_id}/status")
async def update_lead(order_id: str, body: LeadStatusIn, dist: Distributor = Depends(require_distributor)):
    oid = parse_object_id(order_id, "Order")
    now = now_iso()
    event = history_event(dist.name, f"status:{body.status}", body.note)
    changes: dict = {"lead_status": body.status}
    if body.note:
        changes["lead_note"] = body.note
    doc = await db.orders_ledger.find_one_and_update(
        {"_id": oid, "distributor_id": dist.id, "routing_status": "routed"},
        {"$set": changes, "$push": {"lead_history": event}}, return_document=ReturnDocument.AFTER)
    if not doc:
        raise HTTPException(status_code=404, detail="Lead not found")
    if not doc.get("first_response_at"):  # first move off "new" = the response time the admin tracks
        await db.orders_ledger.update_one({"_id": oid, "first_response_at": None}, {"$set": {"first_response_at": now}})
        doc["first_response_at"] = now
    order = Order.from_mongo(doc)
    verified = await _kyc_verified_ids([order])
    return lead_out(order, bool(order.user_id and order.user_id in verified))
