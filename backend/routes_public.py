# Public catalog API. Visitors/free users never receive supply price or Pro content.
import re
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request

from auth import get_optional_user, has_full_access, require_pro
from ratelimit import rate_limit
from routes_searchcheck import require_search_pass
from catalog import (LIVE_FILTER, build_filter, get_live_product_or_404, get_settings, page_meta, paginate_products,
                     parse_object_id, settings_out)
from database import db
from managers import manager_public, pick_manager
from models import INTERNAL_FIELDS, PRO_ONLY_FIELDS, Product, User, net_price, product_public

router = APIRouter(prefix="/api")


@router.get("/")
async def health():
    return {"status": "ok", "app": "Med-Edge"}


@router.get("/settings")
async def public_settings():
    return settings_out(await get_settings())


@router.get("/filters")
async def filters():
    """Companies list + main categories with their sub-categories (for the dropdown menus)."""
    companies = sorted(c for c in await db.products.distinct("company_name", LIVE_FILTER) if c)
    pipeline = [
        {"$match": LIVE_FILTER},
        {"$group": {"_id": "$main_category", "subs": {"$addToSet": "$sub_category"}, "count": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
    ]
    categories = [
        {"name": g["_id"], "sub_categories": sorted(s for s in g["subs"] if s), "count": g["count"]}
        async for g in db.products.aggregate(pipeline) if g["_id"]
    ]
    return {"companies": companies, "categories": categories}


_search_limit = rate_limit("search", 120, 60)  # per address; a hospital network shares one address, so this is generous


@router.get("/products")
async def list_products(
    request: Request,
    user: Optional[User] = Depends(get_optional_user),
    q: Optional[str] = Query(None, max_length=100),
    company: Optional[list[str]] = Query(None),
    main_category: Optional[str] = None,
    sub_category: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
):
    q = "".join(ch for ch in (q or "") if ch.isprintable()).strip()  # no control characters in a search
    if q:  # only real searches are checked; plain browsing of the catalogue and filters is not
        await require_search_pass(request, user)
        await _search_limit(request)
    filt = {**build_filter(q, company, main_category, sub_category), **LIVE_FILTER}
    items, total = await paginate_products(filt, page, page_size)
    return {"items": [product_public(p) for p in items], **page_meta(total, page, page_size)}


def pro_view(p: Product) -> dict:
    return {**p.model_dump(exclude=INTERNAL_FIELDS), "net_landing_price": net_price(p), "locked": False}


@router.get("/products/{product_id}")
async def product_detail(product_id: str, user: Optional[User] = Depends(get_optional_user)):
    p = await get_live_product_or_404(product_id)
    if await has_full_access(user):
        entries = await db.regional_managers.find({"$or": [{"scope": "product", "product_id": p.id}, {"scope": "brand"}]}).to_list(500)
        return {**pro_view(p), "regional_manager": manager_public(pick_manager(entries, p.id, p.company_name))}
    data = p.model_dump(exclude=PRO_ONLY_FIELDS | INTERNAL_FIELDS)
    data["locked"] = True
    return data


@router.get("/products/{product_id}/similar")
async def similar_products(product_id: str, _: User = Depends(require_pro)):
    """Other products in the same sub-category (comparison dropdown)."""
    p = await get_live_product_or_404(product_id)
    cursor = db.products.find({"sub_category": p.sub_category, "_id": {"$ne": parse_object_id(p.id)}, **LIVE_FILTER},
                              {"product_name": 1, "company_name": 1}).sort("product_name", 1).limit(50)
    return [{"id": str(d["_id"]), "product_name": d["product_name"], "company_name": d["company_name"]} async for d in cursor]


def _material(p: Product) -> str:
    for line in f"{p.suture_profile_details}\n{p.full_specifications}".splitlines():
        m = re.match(r"\s*material\s*:\s*(.+)", line, re.I)
        if m:
            return m.group(1).strip()
    return ""


@router.get("/compare")
async def compare(ids: list[str] = Query(..., min_length=1, max_length=3), _: User = Depends(require_pro)):
    rows = []
    for pid in ids:
        p = await get_live_product_or_404(pid)
        rows.append({"id": p.id, "product_name": p.product_name, "company_name": p.company_name,
                     "is_company_authenticated": p.is_company_authenticated, "availability": p.availability, "mrp_price": p.mrp_price,
                     "supply_price": p.supply_price, "tax_percentage": p.tax_percentage,
                     "net_landing_price": net_price(p), "material": _material(p), "image_url_1": p.image_url_1})
    return rows
