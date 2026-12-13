# Shared catalog helpers: search filter, pagination, lookups, settings, ledger builder.
import re
from typing import Optional

from bson import ObjectId
from fastapi import HTTPException

from config import DEFAULT_HERO_BG_IMAGE_URL, DEFAULT_SHOP_PHONE, DEFAULT_WHATSAPP_NUMBER
from database import db
from models import Distributor, Order, Product, SiteSettings, now_iso
from territory import match_distributor

SEARCH_FIELDS = ("product_name", "company_name", "main_category", "sub_category")

# Buyers only ever see published products. Products saved before this field existed have no listing_status and
# count as published ($nin matches a missing field).
HIDDEN_LISTING = ["draft", "pending_review", "rejected"]
LIVE_FILTER = {"listing_status": {"$nin": HIDDEN_LISTING}}


def build_filter(q: Optional[str] = None, companies: Optional[list[str]] = None,
                 main_category: Optional[str] = None, sub_category: Optional[str] = None) -> dict:
    """Mongo filter for instant search + company/category filters."""
    filt: dict = {}
    if q and q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{field: rx} for field in SEARCH_FIELDS]
    if companies:
        filt["company_name"] = {"$in": companies}
    if main_category:
        filt["main_category"] = main_category
    if sub_category:
        filt["sub_category"] = sub_category
    return filt


async def paginate_products(filt: dict, page: int, page_size: int) -> tuple[list[Product], int]:
    total = await db.products.count_documents(filt)
    cursor = (db.products.find(filt).sort([("product_name", 1), ("_id", 1)])
              .skip((page - 1) * page_size).limit(page_size))
    docs = await cursor.to_list(page_size)
    return [Product.from_mongo(d) for d in docs], total


def page_meta(total: int, page: int, page_size: int) -> dict:
    return {"total": total, "page": page, "page_size": page_size,
            "pages": max(1, -(-total // page_size))}


def parse_object_id(value: str, what: str = "Product") -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail=f"{what} not found")
    return ObjectId(value)


async def get_product_or_404(product_id: str) -> Product:
    doc = await db.products.find_one({"_id": parse_object_id(product_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Product not found")
    return Product.from_mongo(doc)


async def get_live_product_or_404(product_id: str) -> Product:
    """Like get_product_or_404, but a draft / pending / rejected product does not exist for buyers."""
    product = await get_product_or_404(product_id)
    if product.listing_status in HIDDEN_LISTING:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


async def get_settings() -> SiteSettings:
    doc = await db.site_settings.find_one({"key": "main"})
    if not doc:
        defaults = SiteSettings(whatsapp_order_number=DEFAULT_WHATSAPP_NUMBER,
                                shop_phone_number=DEFAULT_SHOP_PHONE,
                                hero_bg_image_url=DEFAULT_HERO_BG_IMAGE_URL)
        await db.site_settings.update_one({"key": "main"}, {"$setOnInsert": defaults.to_mongo()}, upsert=True)
        doc = await db.site_settings.find_one({"key": "main"})
    return SiteSettings.from_mongo(doc)


def settings_out(s: SiteSettings) -> dict:
    return s.model_dump(exclude={"key", "id"})


def available_plans(s: SiteSettings) -> list[dict]:
    """Pro plans shown to buyers: enabled by admin AND price above 0."""
    plans = [
        {"id": "monthly", "name": "Monthly Pro", "price": s.monthly_price, "days": 30, "enabled": s.monthly_enabled},
        {"id": "annual", "name": "Annual Pro", "price": s.annual_price, "days": 365, "enabled": s.annual_enabled},
    ]
    return [p for p in plans if p["enabled"] and p["price"] > 0]


async def notify_user(user_id: str | None, kind: str, status: str, title: str, message: str, ref: str = "") -> None:
    """Status alert shown on the client's dashboard (hook for future email/WhatsApp sending)."""
    if not user_id:
        return
    await db.notifications.insert_one({"user_id": user_id, "kind": kind, "status": status, "title": title,
                                       "message": message, "ref": ref, "dismissed": False, "created_at": now_iso()})


def _pct(done: float, target: float) -> float:
    return 100.0 if target <= 0 else round(min(100.0, done / target * 100), 1)


async def build_ledger(user_id: str) -> dict:
    """Account summary + approved ledger (only approved orders count) for ONE user."""
    s = await get_settings()
    approved = [Order.from_mongo(d) async for d in
                db.orders_ledger.find({"user_id": user_id, "approval_status": "approved"}).sort("approved_at", 1)]
    others = [Order.from_mongo(d) async for d in
              db.orders_ledger.find({"user_id": user_id, "approval_status": {"$ne": "approved"}}).sort("created_at", -1)]

    running, rows = 0.0, []
    for seq, o in enumerate(approved, start=1):
        running = round(running + o.total_amount, 2)
        rows.append({"sequence": seq, "id": o.id, "order_reference_no": o.order_reference_no,
                     "approved_at": o.approved_at, "items": o.items_json, "total_quantity": o.total_quantity,
                     "total_amount": o.total_amount, "running_total": running})

    def brief(o: Order) -> dict:  # pending/rejected: value is confirmed only after approval
        return {"id": o.id, "order_reference_no": o.order_reference_no, "created_at": o.created_at,
                "items": [{"product_name": i["product_name"], "company_name": i["company_name"], "quantity": i["quantity"]} for i in o.items_json],
                "total_quantity": o.total_quantity, "approval_status": o.approval_status, "admin_note": o.admin_note}

    count, volume = len(rows), running
    orders_met = s.target_order_sequence_count > 0 and count >= s.target_order_sequence_count
    volume_met = s.target_volume_amount > 0 and volume >= s.target_volume_amount
    return {
        "summary": {
            "approved_orders": count,
            "approved_quantity": sum(r["total_quantity"] for r in rows),
            "approved_value": volume,
            "pending_orders": sum(1 for o in others if o.approval_status == "pending_approval"),
        },
        "scheme": {
            "title": s.active_scheme_title,
            "target_orders": s.target_order_sequence_count,
            "target_volume": s.target_volume_amount,
            "orders_done": count,
            "volume_done": volume,
            "orders_pct": _pct(count, s.target_order_sequence_count),
            "volume_pct": _pct(volume, s.target_volume_amount),
            "eligible": count >= s.target_order_sequence_count and volume >= s.target_volume_amount,
            "orders_target_met": orders_met,
            "volume_target_met": volume_met,
            "milestone_achieved": orders_met or volume_met,
        },
        "ledger": rows,
        "pending": [brief(o) for o in others if o.approval_status == "pending_approval"],
        "rejected": [brief(o) for o in others if o.approval_status == "rejected"],
    }


async def resolve_distributor(pin: str) -> Optional[Distributor]:
    """The ACTIVE distributor who owns this delivery PIN (longest matching prefix), or None."""
    rules: list[tuple[str, str]] = []
    owners: dict[str, Distributor] = {}
    async for doc in db.distributors.find({"status": "active", "territories.0": {"$exists": True}}):
        dist = Distributor.from_mongo(doc)
        owners[dist.id] = dist
        rules.extend((prefix, dist.id) for prefix in dist.territories)
    owner_id = match_distributor(pin, rules)
    return owners.get(owner_id) if owner_id else None
