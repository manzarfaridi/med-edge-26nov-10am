# Company panel API (/api/company/...): a company manages its OWN products, files and representatives.
# Every database call here goes through CompanyScope, which forces the company id taken from the login token,
# so a company can never read or change another company's data. Public file links live in `public_router`.
import asyncio
import re
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from audit import log_audit
from auth import get_current_user
from catalog import LIVE_FILTER, get_settings, page_meta, parse_object_id
from enquiry_stats import response_hours, summarize
from database import db
from media_store import (ALLOWED_EXTS, IMAGE_MAX_BYTES, MEDIA_ID_RE, MEDIA_MAX_FILES, MEDIA_MAX_TOTAL_BYTES, PDF_MAX_BYTES,
                         clean_filename, detect_kind, media_path, pdf_is_risky, process_image, remove_file, write_file)
from models import (AccountLoginIn, AccountStatusIn, Company, CompanyProductIn, CompanyRepIn, ListingStatus, Product, RepFields,
                    User, now_iso)
from panel_auth import company_feature, require_company
from permissions import effective_features, feature_enabled
from ratelimit import rate_limit
from routes_accounts import _insert_rep, _raise_on_conflicts, _rep_out, _rep_rules, _upsert_login
from scope import CompanyScope

router = APIRouter(prefix="/api/company")
public_router = APIRouter(prefix="/api/media")


def _status_for(company: Company, submit: bool) -> str:
    if not submit:
        return "draft"
    return "published" if feature_enabled("company", company.features, "auto_publish") else "pending_review"


def _product_out(doc: dict) -> dict:
    return Product.from_mongo(doc).model_dump()


@router.get("/me")
async def company_me(company: Company = Depends(require_company), user: User = Depends(get_current_user)):
    return {"name": company.name, "slug": company.slug, "login_email": user.email,
            "features": effective_features("company", company.features)}


@router.get("/dashboard")
async def dashboard(company: Company = Depends(company_feature("view_dashboard"))):
    products, reps = CompanyScope(db.products, company.id), CompanyScope(db.reps, company.id)
    counts = {s: await products.count({"listing_status": s}) for s in ("draft", "pending_review", "rejected")}
    counts["published"] = await products.count(LIVE_FILTER)
    deadline, now = (await get_settings()).lead_response_hours, now_iso()
    rep_rows = await CompanyScope(db.rep_leads, company.id).find().to_list(5000)
    dist_rows = await CompanyScope(db.orders_ledger, company.id).find({"source": "company_request"}).to_list(5000)
    return {"products": counts, "reps": {"active": await reps.count({"status": "active"}), "total": await reps.count()},
            "enquiries": {"rep": summarize(rep_rows, deadline, now), "distributor": summarize(dist_rows, deadline, now), "deadline_hours": deadline}}


@router.get("/access-log")
async def access_log(company: Company = Depends(require_company)):
    """When Med-Edge staff looked at this panel in read-only "view as" mode."""
    rows = await CompanyScope(db.audit_log, company.id).find({"action": {"$regex": "^view_as"}}).sort("created_at", -1).limit(100).to_list(100)
    return [{"when": r["created_at"], "action": r["action"], "detail": r.get("detail", "")} for r in rows]


# ---------------- Products ----------------
@router.get("/products")
async def list_products(q: Optional[str] = Query(None, max_length=200), status: Optional[ListingStatus] = None,
                        page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
                        company: Company = Depends(company_feature("manage_products"))):
    scope = CompanyScope(db.products, company.id)
    filt: dict = {}
    if q and q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{"product_name": rx}, {"main_category": rx}, {"sub_category": rx}]
    if status == "published":
        filt.update(LIVE_FILTER)
    elif status:
        filt["listing_status"] = status
    total = await scope.count(filt)
    docs = await scope.find(filt).sort([("product_name", 1), ("_id", 1)]).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return {"items": [_product_out(d) for d in docs], **page_meta(total, page, page_size)}


@router.get("/products/{product_id}")
async def get_product(product_id: str, company: Company = Depends(company_feature("manage_products"))):
    doc = await CompanyScope(db.products, company.id).find_one({"_id": parse_object_id(product_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Product not found")
    return _product_out(doc)


@router.post("/products", status_code=201)
async def create_product(body: CompanyProductIn, company: Company = Depends(company_feature("manage_products")),
                         user: User = Depends(get_current_user)):
    fields = body.model_dump(exclude={"company_name", "is_company_authenticated", "submit"})
    product = Product(**fields, company_name=company.name, company_id=company.id, is_company_authenticated=False,
                      listing_status=_status_for(company, body.submit), updated_at=now_iso())
    res = await CompanyScope(db.products, company.id).insert_one(product.to_mongo())
    product.id = str(res.inserted_id)
    await log_audit(user, "product.create", "product", product.id, company.id, f"{product.product_name} ({product.listing_status})")
    return product.model_dump()


@router.put("/products/{product_id}")
async def update_product(product_id: str, body: CompanyProductIn, company: Company = Depends(company_feature("manage_products")),
                         user: User = Depends(get_current_user)):
    scope, oid = CompanyScope(db.products, company.id), parse_object_id(product_id)
    if not await scope.find_one({"_id": oid}):
        raise HTTPException(status_code=404, detail="Product not found")
    fields = body.model_dump(exclude={"company_name", "is_company_authenticated", "submit"})
    changes = {**fields, "company_name": company.name, "listing_status": _status_for(company, body.submit),
               "review_note": "", "updated_at": now_iso()}  # the verified badge is never touched by a company
    await scope.update_one({"_id": oid}, {"$set": changes})
    await log_audit(user, "product.update", "product", product_id, company.id, f"{body.product_name} ({changes['listing_status']})")
    return _product_out(await scope.find_one({"_id": oid}))


@router.delete("/products/{product_id}")
async def delete_product(product_id: str, company: Company = Depends(company_feature("manage_products")),
                         user: User = Depends(get_current_user)):
    res = await CompanyScope(db.products, company.id).delete_one({"_id": parse_object_id(product_id)})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    await log_audit(user, "product.delete", "product", product_id, company.id)
    return {"deleted": True}


# ---------------- Files (images, brochures, IFU) ----------------
@router.post("/media", status_code=201, dependencies=[Depends(rate_limit("media-upload", 60, 600))])
async def upload_media(file: UploadFile = File(...), company: Company = Depends(company_feature("upload_media")),
                       user: User = Depends(get_current_user)):
    usage = await db.media.aggregate([{"$match": {"company_id": company.id}},
                                      {"$group": {"_id": None, "n": {"$sum": 1}, "bytes": {"$sum": "$size"}}}]).to_list(1)
    count, total = (usage[0]["n"], usage[0]["bytes"]) if usage else (0, 0)
    if count >= MEDIA_MAX_FILES or total >= MEDIA_MAX_TOTAL_BYTES:
        raise HTTPException(status_code=413, detail="Your file storage limit is reached. Delete old files first.")
    data = await file.read(PDF_MAX_BYTES + 1)
    if len(data) > PDF_MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large (PDF limit 15 MB)")
    detected = detect_kind(data[:16])
    if not detected:
        raise HTTPException(status_code=415, detail="Only JPG, PNG and WEBP images and PDF files are allowed")
    kind, ext, content_type = detected
    width = height = 0
    if kind == "image":
        if len(data) > IMAGE_MAX_BYTES:
            raise HTTPException(status_code=413, detail="Images can be at most 5 MB")
        try:
            data, width, height = await asyncio.to_thread(process_image, data, ext)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    elif pdf_is_risky(data):
        raise HTTPException(status_code=400, detail="This PDF contains scripts or embedded programs. Export a plain PDF and try again.")
    media_id = uuid.uuid4().hex
    await asyncio.to_thread(write_file, media_path(company.id, media_id, ext), data)
    doc = {"media_id": media_id, "original_name": clean_filename(file.filename), "content_type": content_type, "kind": kind,
           "ext": ext, "size": len(data), "width": width, "height": height, "created_at": now_iso(), "uploaded_by": user.id}
    await CompanyScope(db.media, company.id).insert_one(doc)
    await log_audit(user, "media.upload", "media", media_id, company.id, f"{doc['original_name']} ({kind}, {len(data)} bytes)")
    return {"media_id": media_id, "url": f"/api/media/{media_id}", "kind": kind, "original_name": doc["original_name"], "size": len(data)}


@router.get("/media")
async def list_media(company: Company = Depends(company_feature("upload_media"))):
    rows = await CompanyScope(db.media, company.id).find({}, {"_id": 0}).sort("created_at", -1).limit(MEDIA_MAX_FILES).to_list(MEDIA_MAX_FILES)
    return [{**r, "url": f"/api/media/{r['media_id']}"} for r in rows]


@router.delete("/media/{media_id}")
async def delete_media(media_id: str, company: Company = Depends(company_feature("upload_media")), user: User = Depends(get_current_user)):
    if not MEDIA_ID_RE.match(media_id):
        raise HTTPException(status_code=404, detail="File not found")
    scope = CompanyScope(db.media, company.id)
    doc = await scope.find_one({"media_id": media_id})
    if not doc:
        raise HTTPException(status_code=404, detail="File not found")
    await asyncio.to_thread(remove_file, media_path(company.id, media_id, doc["ext"]))
    await scope.delete_one({"media_id": media_id})
    await log_audit(user, "media.delete", "media", media_id, company.id, doc.get("original_name", ""))
    return {"deleted": True}


@public_router.get("/{media_id}")
async def serve_media(media_id: str):
    """Public file link. The id is 128 random bits and is listed nowhere until a product that uses it goes live."""
    if not MEDIA_ID_RE.match(media_id):
        raise HTTPException(status_code=404, detail="File not found")
    doc = await db.media.find_one({"media_id": media_id})
    if not doc or doc.get("ext") not in ALLOWED_EXTS:
        raise HTTPException(status_code=404, detail="File not found")
    path = media_path(doc["company_id"], media_id, doc["ext"])  # built from the stored record, never from the request
    if not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    headers = {"X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400",
               "Content-Disposition": f'inline; filename="{clean_filename(doc.get("original_name"))}"',
               "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"}
    return FileResponse(path, media_type=doc["content_type"], headers=headers)


# ---------------- Own representatives ----------------
def _rep_in(body: CompanyRepIn, company: Company) -> RepFields:
    return RepFields(**{**body.model_dump(), "company_id": company.id})


@router.get("/reps")
async def list_reps(company: Company = Depends(company_feature("manage_reps"))):
    docs = await CompanyScope(db.reps, company.id).find().sort("name", 1).to_list(500)
    logins = {u["rep_id"]: u["email"] async for u in db.users.find({"role": "rep", "company_id": company.id}, {"email": 1, "rep_id": 1})}
    return [_rep_out(d, company.name, logins.get(str(d["_id"]), "")) for d in docs]


@router.post("/reps", status_code=201)
async def create_rep(body: CompanyRepIn, company: Company = Depends(company_feature("manage_reps")), user: User = Depends(get_current_user)):
    rep = await _insert_rep(_rep_in(body, company))
    await log_audit(user, "rep.create", "rep", rep.id, company.id, rep.name)
    return _rep_out(await db.reps.find_one({"_id": parse_object_id(rep.id, "Representative")}), company.name)


@router.put("/reps/{rep_id}")
async def update_rep(rep_id: str, body: CompanyRepIn, company: Company = Depends(company_feature("manage_reps")),
                     user: User = Depends(get_current_user)):
    scope, oid = CompanyScope(db.reps, company.id), parse_object_id(rep_id, "Representative")
    old = await scope.find_one({"_id": oid})
    if not old:
        raise HTTPException(status_code=404, detail="Representative not found")
    data = _rep_in(body, company)
    _raise_on_conflicts(data.territories, await _rep_rules(company.id), rep_id)
    await scope.update_one({"_id": oid}, {"$set": {**data.model_dump(exclude={"company_id"}), "status": old.get("status", "active")}})
    await db.users.update_many({"role": "rep", "rep_id": rep_id, "company_id": company.id},
                               {"$set": {"full_name": data.name, "clinic_or_firm_name": data.name}})
    await log_audit(user, "rep.update", "rep", rep_id, company.id, data.name)
    return _rep_out(await scope.find_one({"_id": oid}), company.name)


@router.post("/reps/{rep_id}/status")
async def set_rep_status(rep_id: str, body: AccountStatusIn, company: Company = Depends(company_feature("manage_reps")),
                         user: User = Depends(get_current_user)):
    scope, oid = CompanyScope(db.reps, company.id), parse_object_id(rep_id, "Representative")
    if not await scope.find_one({"_id": oid}):
        raise HTTPException(status_code=404, detail="Representative not found")
    await scope.update_one({"_id": oid}, {"$set": {"status": body.status}})
    await db.users.update_many({"role": "rep", "rep_id": rep_id, "company_id": company.id}, {"$set": {"status": body.status}})
    await log_audit(user, f"rep.{body.status}", "rep", rep_id, company.id)
    return {"status": body.status}


@router.put("/reps/{rep_id}/login")
async def set_rep_login(rep_id: str, body: AccountLoginIn, company: Company = Depends(company_feature("manage_reps")),
                        user: User = Depends(get_current_user)):
    doc = await CompanyScope(db.reps, company.id).find_one({"_id": parse_object_id(rep_id, "Representative")})
    if not doc:
        raise HTTPException(status_code=404, detail="Representative not found")
    result = await _upsert_login(role="rep", match={"rep_id": rep_id, "company_id": company.id}, body=body, full_name=doc["name"],
                                 phone=doc.get("whatsapp") or doc.get("phone", ""),
                                 extra={"company_id": company.id, "rep_id": rep_id, "status": doc.get("status", "active")})
    await log_audit(user, "rep.login_created" if result["created"] else "rep.login_changed", "rep", rep_id, company.id, result["login_email"])
    return result


@router.delete("/reps/{rep_id}")
async def delete_rep(rep_id: str, company: Company = Depends(company_feature("manage_reps")), user: User = Depends(get_current_user)):
    scope, oid = CompanyScope(db.reps, company.id), parse_object_id(rep_id, "Representative")
    doc = await scope.find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=404, detail="Representative not found")
    await db.users.delete_many({"role": "rep", "rep_id": rep_id, "company_id": company.id})
    await scope.delete_one({"_id": oid})
    await log_audit(user, "rep.delete", "rep", rep_id, company.id, doc.get("name", ""))
    return {"deleted": True}


# ---------------- Enquiries buyers sent to this company (read-only) ----------------
@router.get("/enquiries")
async def list_enquiries(kind: Optional[str] = Query(None, pattern="^(rep|distributor)$"), status: Optional[str] = Query(None, pattern="^(new|contacted|quoted|won|lost)$"),
                         page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100), company: Company = Depends(company_feature("view_dashboard"))):
    """Everything buyers asked this company's representatives and authorised distributors, newest first, with response times."""
    def match(d: dict) -> bool:
        return not status or (d.get("lead_status") or "new") == status

    rows: list[dict] = []
    if kind in (None, "rep"):
        for d in await CompanyScope(db.rep_leads, company.id).find().sort("created_at", -1).limit(500).to_list(500):
            if match(d):
                rows.append({"kind": "rep", "reference": d.get("reference", ""), "created_at": d["created_at"], "product_name": d.get("product_name", ""),
                             "quantity": None, "buyer_name": d.get("buyer_name", ""), "clinic_or_firm_name": d.get("clinic_or_firm_name", ""),
                             "city": d.get("city", ""), "delivery_pin_code": d.get("delivery_pin_code", ""), "phone": d.get("phone", ""),
                             "handled_by": d.get("rep_name", ""), "lead_status": d.get("lead_status") or "new", "response_hours": response_hours(d)})
    if kind in (None, "distributor"):
        for d in await CompanyScope(db.orders_ledger, company.id).find({"source": "company_request"}).sort("created_at", -1).limit(500).to_list(500):
            if match(d):
                item = (d.get("items_json") or [{}])[0]
                rows.append({"kind": "distributor", "reference": d.get("order_reference_no", ""), "created_at": d["created_at"], "product_name": item.get("product_name", ""),
                             "quantity": d.get("total_quantity"), "buyer_name": d.get("buyer_name", ""), "clinic_or_firm_name": d.get("clinic_or_firm_name", ""),
                             "city": d.get("city", ""), "delivery_pin_code": d.get("delivery_pin_code", ""), "phone": "",  # the buyer's phone stays between buyer and distributor
                             "handled_by": d.get("distributor_name", ""), "lead_status": d.get("lead_status") or "new", "response_hours": response_hours(d)})
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    start = (page - 1) * page_size
    return {"items": rows[start:start + page_size], **page_meta(len(rows), page, page_size)}


@router.get("/authorisations")
async def my_authorised_distributors(company: Company = Depends(require_company)):
    """The distributors Med-Edge has authorised for this company, with their PIN prefixes (no contact details)."""
    out = []
    for a in await CompanyScope(db.authorisations, company.id).find().to_list(500):
        dist = await db.distributors.find_one({"_id": parse_object_id(a["distributor_id"], "Distributor")}, {"name": 1})
        out.append({"distributor_name": dist["name"] if dist else "(removed)", "territories": a.get("territories", []), "status": a.get("status", "active")})
    return sorted(out, key=lambda r: r["distributor_name"].lower())
