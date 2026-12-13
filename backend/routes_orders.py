# Orders ledger (WhatsApp order logging), private client ledger, sample requisitions.
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, Query
from pymongo import ReturnDocument

from auth import get_current_user, get_optional_user, require_pro
from catalog import LIVE_FILTER, build_ledger, get_product_or_404, parse_object_id, resolve_distributor
from database import db
from quote import build_quote
from ratelimit import rate_limit
from models import Order, OrderIn, OrderItemIn, history_event, Product, SampleIn, SampleRequisition, User, net_price

router = APIRouter(prefix="/api")


async def next_reference_no() -> str:
    counter = await db.counters.find_one_and_update(
        {"_id": "order_ref"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return f"MED-{1000 + counter['seq']}"


@router.get("/pin-route", dependencies=[Depends(rate_limit("pin-route", 60, 60))])
async def pin_route(pin: str = Query(..., pattern=r"^[1-9][0-9]{5}$")):
    """Lets the order form say who will receive the order. The distributor's number is NOT returned here."""
    distributor = await resolve_distributor(pin)
    return {"covered": bool(distributor), "distributor_name": distributor.name if distributor else ""}


@router.post("/orders", status_code=201, dependencies=[Depends(rate_limit("orders", 10, 600))])
async def create_order(body: OrderIn, user: User | None = Depends(get_optional_user)):
    """Saves the order BEFORE WhatsApp opens. Prices are computed on the server (supply + GST)."""
    ids = [parse_object_id(i.product_id) for i in body.items]
    products = {p.id: p for p in [Product.from_mongo(d) async for d in db.products.find({"_id": {"$in": ids}, **LIVE_FILTER})]}
    items, total_qty, total_amount = [], 0, 0.0
    for line in body.items:
        p = products.get(line.product_id)
        if not p:
            raise HTTPException(status_code=400, detail="One of the selected products is no longer available")
        unit = net_price(p)
        subtotal = round(unit * line.quantity, 2)
        items.append({"product_id": p.id, "product_name": p.product_name, "company_name": p.company_name,
                      "sub_category": p.sub_category, "quantity": line.quantity, "unit_price": unit, "subtotal": subtotal})
        total_qty += line.quantity
        total_amount = round(total_amount + subtotal, 2)

    distributor = await resolve_distributor(body.delivery_pin_code)
    order = Order(order_reference_no=await next_reference_no(), user_id=user.id if user else None,
                  buyer_name=body.buyer_name, clinic_or_firm_name=body.clinic_or_firm_name, city=body.city,
                  phone=body.phone, delivery_pin_code=body.delivery_pin_code,
                  routing_status="routed" if distributor else "unassigned",
                  distributor_id=distributor.id if distributor else None,
                  distributor_name=distributor.name if distributor else "",
                  notes=body.notes, items_json=items, total_quantity=total_qty, total_amount=total_amount)
    order.lead_history.append(history_event("Buyer", "created", f"Order placed for PIN {body.delivery_pin_code}"))
    if distributor:
        order.routed_at = order.lead_history[0]["at"]
        order.lead_history.append(history_event("System", "routed", f"Sent to {distributor.name} (PIN territory)"))
    else:
        order.lead_history.append(history_event("System", "unassigned", "No distributor covers this PIN yet; waiting for admin"))
    res = await db.orders_ledger.insert_one(order.to_mongo())
    # Amounts are not returned here: the client sees values only once the admin approves
    return {"id": str(res.inserted_id), "order_reference_no": order.order_reference_no,
            "approval_status": order.approval_status, "linked_to_account": bool(user),
            "routed": bool(distributor),
            "distributor": {"id": distributor.id, "name": distributor.name,
                            "whatsapp_number": distributor.whatsapp_number} if distributor else None}


class QuoteIn(BaseModel):
    items: list[OrderItemIn] = Field(min_length=1, max_length=200)


@router.post("/pro/quote", dependencies=[Depends(rate_limit("quote", 120, 60))])
async def pro_quote(body: QuoteIn, _: User = Depends(require_pro)):
    """Grand Sum & Tax Breakdown (supply price + GST per line) for the selected products. Pro members only."""
    ids = [parse_object_id(i.product_id) for i in body.items]
    products = {str(d["_id"]): {**d, "id": str(d["_id"])} async for d in db.products.find({"_id": {"$in": ids}, **LIVE_FILTER})}
    lines = []
    for item in body.items:
        p = products.get(item.product_id)
        if not p:
            raise HTTPException(status_code=400, detail="One of the selected products is no longer available")
        lines.append((p, item.quantity))
    return build_quote(lines)


@router.get("/my-ledger")
async def my_ledger(user_id: str | None = None, user: User = Depends(get_current_user)):
    """Strictly the caller's own ledger. Asking for anyone else's id is forbidden."""
    if user_id and user_id != user.id:
        raise HTTPException(status_code=403, detail="You can only view your own account ledger")
    return await build_ledger(user.id)


@router.get("/my-notifications")
async def my_notifications(user: User = Depends(get_current_user)):
    """Undismissed status alerts for the caller only."""
    cursor = db.notifications.find({"user_id": user.id, "dismissed": False}).sort("created_at", -1).limit(10)
    return [{"id": str(d["_id"]), **{k: d[k] for k in ("kind", "status", "title", "message", "ref", "created_at")}}
            async for d in cursor]


@router.post("/my-notifications/{notification_id}/dismiss")
async def dismiss_notification(notification_id: str, user: User = Depends(get_current_user)):
    res = await db.notifications.update_one(
        {"_id": parse_object_id(notification_id, "Notification"), "user_id": user.id}, {"$set": {"dismissed": True}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"dismissed": True}


@router.post("/sample-requisitions", status_code=201)
async def request_sample(body: SampleIn, user: User = Depends(require_pro)):
    product = await get_product_or_404(body.product_id)
    req = SampleRequisition(user_id=user.id, product_name=product.product_name, **body.model_dump())
    res = await db.sample_requisitions.insert_one(req.to_mongo())
    return {"id": str(res.inserted_id), "status": "pending"}
