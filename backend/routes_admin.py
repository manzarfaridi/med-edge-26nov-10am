# Admin API (role == 'admin' only): products, CSV, settings, orders, KYC, ledgers, samples.
import csv
import io
import re
from datetime import datetime, timezone
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import ValidationError

from auth import require_admin, user_out
from catalog import (build_filter, build_ledger, get_product_or_404, get_settings, notify_user, page_meta,
                     paginate_products, parse_object_id, settings_out)
from company_lookup import resolve_company_id
from database import db
from permissions import STAFF_ROLES
from whatsapp import kyc_message, send_whatsapp_background, wa_link
from models import (KycDecisionIn, Order, OrderDecisionIn, Product, ProductFields, SampleRequisition,
                    SampleStatusIn, SiteSettingsFields, SiteSettingsUpdate, User)

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])

CSV_FIELDS = list(ProductFields.model_fields.keys())
MAX_CSV_BYTES = 5 * 1024 * 1024


# ---------------- Products ----------------
@router.get("/products")
async def admin_list_products(q: Optional[str] = Query(None, max_length=200),
                              page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    items, total = await paginate_products(build_filter(q), page, page_size)
    return {"items": [p.model_dump() for p in items], **page_meta(total, page, page_size)}


@router.get("/products/{product_id}")
async def admin_get_product(product_id: str):
    return (await get_product_or_404(product_id)).model_dump()


@router.post("/products", status_code=201)
async def create_product(body: ProductFields):
    product = Product(**body.model_dump(), company_id=await resolve_company_id(body.company_name))
    res = await db.products.insert_one(product.to_mongo())
    product.id = str(res.inserted_id)
    return product.model_dump()


@router.put("/products/{product_id}")
async def update_product(product_id: str, body: ProductFields):
    changes = {**body.model_dump(), "company_id": await resolve_company_id(body.company_name)}
    res = await db.products.update_one({"_id": parse_object_id(product_id)}, {"$set": changes})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    return (await get_product_or_404(product_id)).model_dump()


@router.delete("/products/{product_id}")
async def delete_product(product_id: str):
    res = await db.products.delete_one({"_id": parse_object_id(product_id)})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"deleted": True}


# ---------------- Settings (site, scheme, plans) ----------------
@router.put("/settings")
async def update_settings(body: SiteSettingsUpdate):
    current = await get_settings()
    changes = body.model_dump(exclude_none=True)
    try:
        merged = SiteSettingsFields(**{**current.model_dump(), **changes})  # full validation
    except ValidationError as exc:
        err = exc.errors()[0]
        raise HTTPException(status_code=422, detail=f"{'.'.join(map(str, err['loc']))}: {err['msg']}")
    await db.site_settings.update_one({"key": "main"}, {"$set": merged.model_dump()})
    return settings_out(await get_settings())


# ---------------- CSV bulk upload ----------------
def _row_to_fields(row: dict) -> ProductFields:
    data = {k: row[k] for k in CSV_FIELDS if row.get(k, "") != ""}
    if "is_company_authenticated" in data:
        data["is_company_authenticated"] = data["is_company_authenticated"].lower() in ("true", "yes", "1", "y")
    return ProductFields(**data)


@router.post("/products/csv-upload")
async def csv_upload(file: UploadFile = File(...)):
    """Bulk add products. Rows with a valid existing `id` column update that product instead."""
    raw = await file.read()
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(status_code=413, detail="CSV is larger than 5 MB")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="CSV must be UTF-8 encoded")
    reader = csv.DictReader(io.StringIO(text))
    headers = [h.strip() for h in (reader.fieldnames or [])]
    if "product_name" not in headers:
        raise HTTPException(status_code=400, detail="CSV header must include product_name (download the sample CSV)")

    inserted, updated, errors = 0, 0, []
    for line_no, row in enumerate(reader, start=2):
        row = {(k or "").strip(): (v or "").strip() for k, v in row.items() if k}
        if not any(row.values()):
            continue
        try:
            fields = _row_to_fields(row)
        except ValidationError as exc:
            err = exc.errors()[0]
            errors.append({"row": line_no, "error": f"{'.'.join(map(str, err['loc']))}: {err['msg']}"})
            continue
        row_id = row.get("id", "")
        if row_id and ObjectId.is_valid(row_id):
            res = await db.products.update_one({"_id": ObjectId(row_id)},
                                               {"$set": {**fields.model_dump(), "company_id": await resolve_company_id(fields.company_name)}})
            if res.matched_count:
                updated += 1
                continue
        await db.products.insert_one(Product(**fields.model_dump(), company_id=await resolve_company_id(fields.company_name)).to_mongo())
        inserted += 1
    return {"inserted": inserted, "updated": updated, "errors": errors[:50], "error_count": len(errors)}


# ---------------- Orders approval ----------------
@router.get("/orders")
async def list_orders(status: Optional[Literal["pending_approval", "approved", "rejected"]] = None,
                      user_id: Optional[str] = None, q: Optional[str] = Query(None, max_length=50),
                      routing: Optional[Literal["routed", "unassigned", "legacy"]] = None,
                      lead: Optional[Literal["new", "contacted", "quoted", "won", "lost"]] = None,
                      page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    filt: dict = {}
    if status:
        filt["approval_status"] = status
    if routing:
        filt["routing_status"] = routing
    if lead:
        filt["lead_status"] = {"$in": ["new", None]} if lead == "new" else lead  # old orders have no field = new
    if user_id:
        filt["user_id"] = user_id
    if q:
        filt["order_reference_no"] = {"$regex": re.escape(q.strip().upper())}
    total = await db.orders_ledger.count_documents(filt)
    docs = await db.orders_ledger.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return {"items": [Order.from_mongo(d).model_dump() for d in docs], **page_meta(total, page, page_size)}


async def _decide(order_id: str, status: str, note: str) -> dict:
    changes = {"approval_status": status, "admin_note": note}
    if status == "approved":
        changes["approved_at"] = datetime.now(timezone.utc).isoformat()
    doc = await db.orders_ledger.find_one_and_update(
        {"_id": parse_object_id(order_id, "Order"), "approval_status": "pending_approval"}, {"$set": changes},
        return_document=True)
    if not doc:
        raise HTTPException(status_code=409, detail="Order not found or already decided")
    order = Order.from_mongo(doc)
    word = "approved" if status == "approved" else "rejected"
    msg = (f"Your order {order.order_reference_no} has been approved and added to your ledger." if word == "approved"
           else f"Your order {order.order_reference_no} was rejected.") + (f" Note: {note}" if note else "")
    await notify_user(order.user_id, "order", word, f"Order {order.order_reference_no} {word}", msg, order.order_reference_no)
    return order.model_dump()


@router.post("/orders/{order_id}/approve")
async def approve_order(order_id: str, body: OrderDecisionIn):
    return await _decide(order_id, "approved", body.admin_note)


@router.post("/orders/{order_id}/reject")
async def reject_order(order_id: str, body: OrderDecisionIn):
    return await _decide(order_id, "rejected", body.admin_note)


# ---------------- Users / KYC / client ledgers ----------------
@router.get("/users")
async def list_users(kyc_status: Optional[Literal["pending", "verified", "rejected"]] = None,
                     q: Optional[str] = Query(None, max_length=100),
                     page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    filt: dict = {"role": {"$nin": list(STAFF_ROLES)}}
    if kyc_status:
        filt["kyc_status"] = kyc_status
    if q:
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{"full_name": rx}, {"email": rx}, {"clinic_or_firm_name": rx}, {"phone": rx}]
    total = await db.users.count_documents(filt)
    docs = await db.users.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return {"items": [user_out(User.from_mongo(d)) for d in docs], **page_meta(total, page, page_size)}


@router.post("/users/{user_id}/kyc")
async def decide_kyc(user_id: str, body: KycDecisionIn, request: Request):
    oid = parse_object_id(user_id, "User")
    doc = await db.users.find_one({"_id": oid, "role": {"$nin": list(STAFF_ROLES)}})
    if not doc:
        raise HTTPException(status_code=404, detail="User not found")
    if not user_out(User.from_mongo(doc))["kyc_submitted"]:
        raise HTTPException(status_code=400, detail="This buyer has not submitted any KYC proof yet")
    await db.users.update_one({"_id": oid}, {"$set": {"kyc_status": body.kyc_status, "admin_remarks": body.admin_remarks}})
    # the newest decision replaces any older KYC alert on the buyer's dashboard
    await db.notifications.update_many({"user_id": user_id, "kind": "kyc", "dismissed": False}, {"$set": {"dismissed": True}})
    ok = body.kyc_status == "verified"
    await notify_user(user_id, "kyc", body.kyc_status, "KYC verified" if ok else "KYC rejected",
                      "Your KYC documents are verified. Pro features can now be unlocked." if ok
                      else f"Your KYC documents were rejected. Reason: {body.admin_remarks}. Please re-upload.")
    user = User.from_mongo(await db.users.find_one({"_id": ObjectId(user_id)}))
    text = kyc_message(body.kyc_status, user.full_name, user.kyc_proof_label, body.admin_remarks, request.headers.get("origin", ""))
    send_whatsapp_background(user.phone, text)  # automatic only when the WhatsApp Cloud API is configured
    return {**user_out(user), "whatsapp_link": wa_link(user.phone, text)}


@router.get("/users/{user_id}/ledger")
async def client_ledger(user_id: str):
    doc = await db.users.find_one({"_id": parse_object_id(user_id, "User")})
    if not doc:
        raise HTTPException(status_code=404, detail="User not found")
    return {"user": user_out(User.from_mongo(doc)), **await build_ledger(user_id)}


# ---------------- Sample requisitions ----------------
@router.get("/samples")
async def list_samples(status: Optional[Literal["pending", "dispatched"]] = None,
                       page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    filt = {"status": status} if status else {}
    total = await db.sample_requisitions.count_documents(filt)
    docs = await db.sample_requisitions.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return {"items": [SampleRequisition.from_mongo(d).model_dump() for d in docs], **page_meta(total, page, page_size)}


@router.post("/samples/{sample_id}/status")
async def update_sample(sample_id: str, body: SampleStatusIn):
    res = await db.sample_requisitions.update_one({"_id": parse_object_id(sample_id, "Request")}, {"$set": {"status": body.status}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Request not found")
    return {"id": sample_id, "status": body.status}
