# Admin "Accounts" API: companies, their representatives, their panel logins, feature switches, bulk CSV add,
# and the audit log. Admin only. Distributors keep their own routes (routes_distributors.py).
import re
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

from audit import log_audit
from auth import EMAIL_RE, create_view_as_token, hash_password, require_admin
from bulk import parse_csv
from catalog import page_meta, parse_object_id
from company_lookup import resolve_company_id
from company_logic import slugify, unique_slug
from database import db
from managers import brand_key
from media_store import media_path, remove_file
from enquiry_stats import response_hours, summarize
from models import (AccountLoginIn, AccountStatus, AccountStatusIn, Authorisation, AuthorisationFields, Company, CompanyFields, FeaturesIn,
                    Product, Rep, RepFields, ReviewDecisionIn, User, ViewAsIn, now_iso)
from permissions import FEATURES, clean_features, default_features
from territory import find_conflicts
from view_as import VIEW_AS_TTL_MINUTES

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])

MAX_CSV_BYTES = 1024 * 1024
COMPANY_COLS = ["name", "contact_person", "email", "phone", "whatsapp", "website", "address", "notes"]
REP_COLS = ["company", "name", "designation", "region", "phone", "whatsapp", "email", "photo_url", "territories"]
UNLINKED = {"$or": [{"company_id": ""}, {"company_id": None}, {"company_id": {"$exists": False}}]}


def _first_error(exc: ValidationError) -> str:
    err = exc.errors()[0]
    return f"{'.'.join(map(str, err['loc']))}: {err['msg']}"


async def _read_csv(file: UploadFile) -> str:
    raw = await file.read()
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(status_code=413, detail="CSV is larger than 1 MB")
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="CSV must be UTF-8 encoded")


async def _upsert_login(*, role: str, match: dict, body: AccountLoginIn, full_name: str, phone: str, extra: dict) -> dict:
    """Create the panel login for a company or rep, or change its email / reset its password."""
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    existing = await db.users.find_one({"role": role, **match})
    clash = await db.users.find_one({"email": email})
    if clash and (not existing or clash["_id"] != existing["_id"]):
        raise HTTPException(status_code=409, detail="This email is already used by another account")
    if existing:
        changes = {"email": email, "full_name": full_name, "clinic_or_firm_name": full_name}
        if body.password:
            changes["password_hash"] = hash_password(body.password)
        await db.users.update_one({"_id": existing["_id"]}, {"$set": changes})
        return {"login_email": email, "created": False, "password_changed": bool(body.password)}
    if not body.password:
        raise HTTPException(status_code=400, detail="Set a password (at least 8 characters) for the new login")
    user = User(full_name=full_name, clinic_or_firm_name=full_name, email=email, phone=phone,
                password_hash=hash_password(body.password), role=role, kyc_status="verified", **extra)
    try:
        await db.users.insert_one(user.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="This email is already used by another account")
    return {"login_email": email, "created": True, "password_changed": True}


# ---------------- Companies ----------------
def _company_out(doc: dict, products: int = 0, reps: int = 0, login_email: str = "") -> dict:
    company = Company.from_mongo(doc)
    out = company.model_dump()
    stored = {k: v for k, v in company.features.items() if k in FEATURES["company"] and isinstance(v, bool)}
    out["features"] = {**default_features("company"), **stored}
    out.update(product_count=products, rep_count=reps, login_email=login_email)
    return out


async def _company_doc(company_id: str) -> dict:
    doc = await db.companies.find_one({"_id": parse_object_id(company_id, "Company")})
    if not doc:
        raise HTTPException(status_code=404, detail="Company not found")
    return doc


async def _unlinked_groups() -> list[dict]:
    return [g async for g in db.products.aggregate([{"$match": UNLINKED}, {"$group": {"_id": "$company_name", "n": {"$sum": 1}}},
                                                    {"$sort": {"n": -1}}])]


async def _link_products(company_id: str, key: str) -> int:
    """Attach products typed with this company's name (any spelling) that have no company yet."""
    linked = 0
    for g in await _unlinked_groups():
        if brand_key(g["_id"]) == key:
            res = await db.products.update_many({"company_name": g["_id"], **UNLINKED}, {"$set": {"company_id": company_id}})
            linked += res.modified_count
    return linked


@router.get("/companies")
async def list_companies(q: Optional[str] = Query(None, max_length=100), status: Optional[AccountStatus] = None):
    filt: dict = {}
    if status:
        filt["status"] = status
    if q:
        filt["name"] = {"$regex": re.escape(q.strip()), "$options": "i"}
    docs = await db.companies.find(filt).sort("name_key", 1).to_list(1000)
    ids = [str(d["_id"]) for d in docs]
    products = {g["_id"]: g["n"] async for g in db.products.aggregate(
        [{"$match": {"company_id": {"$in": ids}}}, {"$group": {"_id": "$company_id", "n": {"$sum": 1}}}])}
    reps = {g["_id"]: g["n"] async for g in db.reps.aggregate(
        [{"$match": {"company_id": {"$in": ids}}}, {"$group": {"_id": "$company_id", "n": {"$sum": 1}}}])}
    logins = {u["company_id"]: u["email"] async for u in db.users.find({"role": "company", "company_id": {"$in": ids}},
                                                                        {"email": 1, "company_id": 1})}
    return [_company_out(d, products.get(str(d["_id"]), 0), reps.get(str(d["_id"]), 0), logins.get(str(d["_id"]), "")) for d in docs]


@router.get("/companies/unlinked")
async def unlinked_products():
    """Company names typed on products that have no company account yet (so the admin can create them)."""
    return [{"company_name": g["_id"], "count": g["n"]} for g in await _unlinked_groups() if g["_id"]]


@router.post("/companies/relink")
async def relink_products(admin: User = Depends(require_admin)):
    linked = 0
    for g in await _unlinked_groups():
        cid = await resolve_company_id(g["_id"])
        if cid:
            res = await db.products.update_many({"company_name": g["_id"], **UNLINKED}, {"$set": {"company_id": cid}})
            linked += res.modified_count
    await log_audit(admin, "company.relink", "product", detail=f"{linked} products linked")
    return {"linked": linked}


async def _insert_company(body: CompanyFields, taken_slugs: Optional[set] = None) -> Company:
    key = brand_key(body.name)
    if await db.companies.find_one({"name_key": key}):
        raise HTTPException(status_code=409, detail="A company with this name already exists")
    if taken_slugs is None:
        taken_slugs = {d["slug"] async for d in db.companies.find({}, {"slug": 1})}
    slug = unique_slug(slugify(body.name), taken_slugs)
    company = Company(**body.model_dump(), slug=slug, name_key=key, features=default_features("company"))
    try:
        res = await db.companies.insert_one(company.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="A company with this name already exists")
    taken_slugs.add(slug)
    company.id = str(res.inserted_id)
    await _link_products(company.id, key)
    return company


@router.post("/companies", status_code=201)
async def create_company(body: CompanyFields, admin: User = Depends(require_admin)):
    company = await _insert_company(body)
    await log_audit(admin, "company.create", "company", company.id, company.id, company.name)
    return _company_out(await db.companies.find_one({"_id": parse_object_id(company.id, "Company")}),
                        products=await db.products.count_documents({"company_id": company.id}))


@router.put("/companies/{company_id}")
async def update_company(company_id: str, body: CompanyFields, admin: User = Depends(require_admin)):
    old = await _company_doc(company_id)
    key = brand_key(body.name)
    if key != old.get("name_key") and await db.companies.find_one({"name_key": key}):
        raise HTTPException(status_code=409, detail="A company with this name already exists")
    try:
        await db.companies.update_one({"_id": old["_id"]}, {"$set": {**body.model_dump(), "status": old.get("status", "active"), "name_key": key}})
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="A company with this name already exists")
    if body.name != old.get("name"):  # keep the names shown to buyers in step
        await db.products.update_many({"company_id": company_id}, {"$set": {"company_name": body.name}})
        await db.regional_managers.update_many({"company_name": old.get("name")}, {"$set": {"company_name": body.name}})
    await db.users.update_many({"role": "company", "company_id": company_id},
                               {"$set": {"full_name": body.name, "clinic_or_firm_name": body.name}})
    await log_audit(admin, "company.update", "company", company_id, company_id, body.name)
    return _company_out(await db.companies.find_one({"_id": old["_id"]}))


@router.post("/companies/{company_id}/status")
async def set_company_status(company_id: str, body: AccountStatusIn, admin: User = Depends(require_admin)):
    doc = await _company_doc(company_id)
    await db.companies.update_one({"_id": doc["_id"]}, {"$set": {"status": body.status}})
    await db.users.update_many({"role": "company", "company_id": company_id}, {"$set": {"status": body.status}})
    if body.status == "suspended":
        await db.users.update_many({"role": "rep", "company_id": company_id}, {"$set": {"status": "suspended"}})
    else:  # only representatives that are themselves active get their login back
        active = [str(r["_id"]) async for r in db.reps.find({"company_id": company_id, "status": "active"}, {"_id": 1})]
        await db.users.update_many({"role": "rep", "company_id": company_id, "rep_id": {"$in": active}}, {"$set": {"status": "active"}})
    await log_audit(admin, f"company.{body.status}", "company", company_id, company_id, doc.get("name", ""))
    return {"status": body.status}


@router.put("/companies/{company_id}/features")
async def set_company_features(company_id: str, body: FeaturesIn, admin: User = Depends(require_admin)):
    doc = await _company_doc(company_id)
    try:
        features = clean_features("company", body.features)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    await db.companies.update_one({"_id": doc["_id"]}, {"$set": {"features": features}})
    await log_audit(admin, "company.features", "company", company_id, company_id,
                    ", ".join(f"{k}={'on' if v else 'off'}" for k, v in features.items()))
    return {"features": features}


@router.put("/companies/{company_id}/login")
async def set_company_login(company_id: str, body: AccountLoginIn, admin: User = Depends(require_admin)):
    doc = await _company_doc(company_id)
    result = await _upsert_login(role="company", match={"company_id": company_id}, body=body, full_name=doc["name"],
                                 phone=doc.get("whatsapp") or doc.get("phone", ""),
                                 extra={"company_id": company_id, "status": doc.get("status", "active")})
    await log_audit(admin, "company.login_created" if result["created"] else "company.login_changed", "company", company_id,
                    company_id, f"{result['login_email']}{' (password reset)' if result['password_changed'] and not result['created'] else ''}")
    return result


@router.delete("/companies/{company_id}")
async def delete_company(company_id: str, admin: User = Depends(require_admin)):
    doc = await _company_doc(company_id)
    if await db.products.count_documents({"company_id": company_id}) or await db.reps.count_documents({"company_id": company_id}):
        raise HTTPException(status_code=409, detail="This company still has products or representatives. Suspend it instead, or remove those first.")
    async for m in db.media.find({"company_id": company_id}, {"media_id": 1, "ext": 1}):  # its uploaded files go too
        remove_file(media_path(company_id, m["media_id"], m["ext"]))
    await db.media.delete_many({"company_id": company_id})
    await db.users.delete_many({"role": "company", "company_id": company_id})
    await db.companies.delete_one({"_id": doc["_id"]})
    await log_audit(admin, "company.delete", "company", company_id, company_id, doc.get("name", ""))
    return {"deleted": True}


@router.post("/companies/csv-upload")
async def companies_csv(file: UploadFile = File(...), admin: User = Depends(require_admin)):
    try:
        rows, errors = parse_csv(await _read_csv(file), required=["name"], allowed=COMPANY_COLS)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    taken = {d["slug"] async for d in db.companies.find({}, {"slug": 1})}
    added = 0
    for line_no, row in rows:
        try:
            await _insert_company(CompanyFields(**row), taken)
            added += 1
        except ValidationError as exc:
            errors.append({"row": line_no, "error": _first_error(exc)})
        except HTTPException as exc:
            errors.append({"row": line_no, "error": exc.detail})
    await log_audit(admin, "company.csv", "company", detail=f"{added} added, {len(errors)} with errors")
    return {"added": added, "errors": errors[:50], "error_count": len(errors)}


# ---------------- Representatives ----------------
def _rep_out(doc: dict, company_name: str = "", login_email: str = "") -> dict:
    rep = Rep.from_mongo(doc)
    out = rep.model_dump()
    stored = {k: v for k, v in rep.features.items() if k in FEATURES["rep"] and isinstance(v, bool)}
    out["features"] = {**default_features("rep"), **stored}
    out.update(company_name=company_name, login_email=login_email)
    return out


async def _rep_doc(rep_id: str) -> dict:
    doc = await db.reps.find_one({"_id": parse_object_id(rep_id, "Representative")})
    if not doc:
        raise HTTPException(status_code=404, detail="Representative not found")
    return doc


async def _rep_rules(company_id: str) -> list[tuple[str, str]]:
    return [(p, str(d["_id"])) async for d in db.reps.find({"company_id": company_id}, {"territories": 1}) for p in d.get("territories", [])]


def _raise_on_conflicts(prefixes: list[str], rules: list[tuple[str, str]], own_id: Optional[str]) -> None:
    clash = find_conflicts(prefixes, rules, own_id)
    if clash:
        raise HTTPException(status_code=409, detail="Already given to another representative of this company: " + ", ".join(sorted(clash)))


@router.get("/reps")
async def list_reps(company_id: Optional[str] = Query(None, max_length=40), q: Optional[str] = Query(None, max_length=100),
                    status: Optional[AccountStatus] = None):
    filt: dict = {}
    if company_id:
        filt["company_id"] = company_id
    if status:
        filt["status"] = status
    if q:
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{"name": rx}, {"region": rx}, {"phone": rx}, {"whatsapp": rx}]
    docs = await db.reps.find(filt).sort([("company_id", 1), ("name", 1)]).to_list(2000)
    cids = list({d["company_id"] for d in docs})
    names = {str(c["_id"]): c["name"] async for c in db.companies.find({"_id": {"$in": [parse_object_id(c, "Company") for c in cids]}}, {"name": 1})} if cids else {}
    logins = {u["rep_id"]: u["email"] async for u in db.users.find({"role": "rep", "rep_id": {"$in": [str(d["_id"]) for d in docs]}},
                                                                    {"email": 1, "rep_id": 1})}
    return [_rep_out(d, names.get(d["company_id"], ""), logins.get(str(d["_id"]), "")) for d in docs]


async def _insert_rep(body: RepFields, rules_cache: Optional[dict] = None) -> Rep:
    await _company_doc(body.company_id)  # 404 if the company does not exist
    if rules_cache is not None and body.company_id in rules_cache:
        rules = rules_cache[body.company_id]
    else:
        rules = await _rep_rules(body.company_id)
        if rules_cache is not None:
            rules_cache[body.company_id] = rules
    rep = Rep(**body.model_dump(), features=default_features("rep"))
    _raise_on_conflicts(rep.territories, rules, None)
    res = await db.reps.insert_one(rep.to_mongo())
    rep.id = str(res.inserted_id)
    rules.extend((p, rep.id) for p in rep.territories)
    return rep


@router.post("/reps", status_code=201)
async def create_rep(body: RepFields, admin: User = Depends(require_admin)):
    rep = await _insert_rep(body)
    await log_audit(admin, "rep.create", "rep", rep.id, rep.company_id, rep.name)
    return _rep_out(await db.reps.find_one({"_id": parse_object_id(rep.id, "Representative")}))


@router.put("/reps/{rep_id}")
async def update_rep(rep_id: str, body: RepFields, admin: User = Depends(require_admin)):
    old = await _rep_doc(rep_id)
    if body.company_id != old["company_id"]:
        raise HTTPException(status_code=400, detail="A representative cannot be moved to another company. Add a new one instead.")
    _raise_on_conflicts(body.territories, await _rep_rules(old["company_id"]), rep_id)
    await db.reps.update_one({"_id": old["_id"]}, {"$set": {**body.model_dump(), "status": old.get("status", "active")}})
    await db.users.update_many({"role": "rep", "rep_id": rep_id}, {"$set": {"full_name": body.name, "clinic_or_firm_name": body.name}})
    await log_audit(admin, "rep.update", "rep", rep_id, old["company_id"], body.name)
    return _rep_out(await db.reps.find_one({"_id": old["_id"]}))


@router.post("/reps/{rep_id}/status")
async def set_rep_status(rep_id: str, body: AccountStatusIn, admin: User = Depends(require_admin)):
    doc = await _rep_doc(rep_id)
    await db.reps.update_one({"_id": doc["_id"]}, {"$set": {"status": body.status}})
    company = await db.companies.find_one({"_id": parse_object_id(doc["company_id"], "Company")}, {"status": 1})
    login_status = "active" if body.status == "active" and company and company.get("status") == "active" else "suspended"
    await db.users.update_many({"role": "rep", "rep_id": rep_id}, {"$set": {"status": login_status}})
    await log_audit(admin, f"rep.{body.status}", "rep", rep_id, doc["company_id"], doc.get("name", ""))
    return {"status": body.status}


@router.put("/reps/{rep_id}/features")
async def set_rep_features(rep_id: str, body: FeaturesIn, admin: User = Depends(require_admin)):
    doc = await _rep_doc(rep_id)
    try:
        features = clean_features("rep", body.features)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    await db.reps.update_one({"_id": doc["_id"]}, {"$set": {"features": features}})
    await log_audit(admin, "rep.features", "rep", rep_id, doc["company_id"], ", ".join(f"{k}={'on' if v else 'off'}" for k, v in features.items()))
    return {"features": features}


@router.put("/reps/{rep_id}/login")
async def set_rep_login(rep_id: str, body: AccountLoginIn, admin: User = Depends(require_admin)):
    doc = await _rep_doc(rep_id)
    company = await _company_doc(doc["company_id"])
    start = "active" if doc.get("status") == "active" and company.get("status") == "active" else "suspended"
    result = await _upsert_login(role="rep", match={"rep_id": rep_id}, body=body, full_name=doc["name"],
                                 phone=doc.get("whatsapp") or doc.get("phone", ""),
                                 extra={"company_id": doc["company_id"], "rep_id": rep_id, "status": start})
    await log_audit(admin, "rep.login_created" if result["created"] else "rep.login_changed", "rep", rep_id, doc["company_id"],
                    f"{result['login_email']}{' (password reset)' if result['password_changed'] and not result['created'] else ''}")
    return result


@router.delete("/reps/{rep_id}")
async def delete_rep(rep_id: str, admin: User = Depends(require_admin)):
    doc = await _rep_doc(rep_id)
    await db.users.delete_many({"role": "rep", "rep_id": rep_id})
    await db.reps.delete_one({"_id": doc["_id"]})
    await log_audit(admin, "rep.delete", "rep", rep_id, doc["company_id"], doc.get("name", ""))
    return {"deleted": True}


@router.post("/reps/csv-upload")
async def reps_csv(file: UploadFile = File(...), admin: User = Depends(require_admin)):
    try:
        rows, errors = parse_csv(await _read_csv(file), required=["company", "name"], allowed=REP_COLS)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    added, company_ids, rules_cache = 0, {}, {}
    for line_no, row in rows:
        name = row.pop("company")
        if name not in company_ids:
            company_ids[name] = await resolve_company_id(name)
        cid = company_ids[name]
        if not cid:
            errors.append({"row": line_no, "error": f"Company '{name}' not found. Add the company first."})
            continue
        try:
            await _insert_rep(RepFields(**row, company_id=cid), rules_cache)
            added += 1
        except ValidationError as exc:
            errors.append({"row": line_no, "error": _first_error(exc)})
        except HTTPException as exc:
            errors.append({"row": line_no, "error": exc.detail})
    await log_audit(admin, "rep.csv", "rep", detail=f"{added} added, {len(errors)} with errors")
    return {"added": added, "errors": errors[:50], "error_count": len(errors)}


# ---------------- Audit log ----------------
@router.get("/audit-log")
async def audit_log(company_id: Optional[str] = Query(None, max_length=40), action: Optional[str] = Query(None, max_length=60),
                    q: Optional[str] = Query(None, max_length=60), page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    filt: dict = {}
    if company_id:
        filt["company_id"] = company_id
    if action:
        filt["action"] = {"$regex": "^" + re.escape(action)}
    if q:
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{"actor_name": rx}, {"detail": rx}, {"target_id": rx}]
    total = await db.audit_log.count_documents(filt)
    docs = await db.audit_log.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    items = [{**{k: v for k, v in d.items() if k != "_id"}, "id": str(d["_id"])} for d in docs]
    return {"items": items, **page_meta(total, page, page_size)}


# ---------------- Product review (products a company sent for approval) ----------------
@router.get("/review/products")
async def review_queue(status: str = Query("pending_review", pattern="^(pending_review|rejected)$")):
    docs = await db.products.find({"listing_status": status}).sort("updated_at", -1).to_list(200)
    return [Product.from_mongo(d).model_dump() for d in docs]


@router.post("/review/products/{product_id}")
async def review_product(product_id: str, body: ReviewDecisionIn, admin: User = Depends(require_admin)):
    oid = parse_object_id(product_id)
    doc = await db.products.find_one({"_id": oid, "listing_status": "pending_review"})
    if not doc:
        raise HTTPException(status_code=404, detail="This product is not waiting for review")
    if body.decision == "reject" and not body.note:
        raise HTTPException(status_code=400, detail="Add a short reason so the company knows what to fix")
    approved = body.decision == "approve"
    await db.products.update_one({"_id": oid}, {"$set": {"listing_status": "published" if approved else "rejected",
                                                           "review_note": "" if approved else body.note, "updated_at": now_iso()}})
    await log_audit(admin, "product.approve" if approved else "product.reject", "product", product_id, doc.get("company_id", ""),
                    f"{doc.get('product_name', '')}{'' if approved else ': ' + body.note}")
    return {"listing_status": "published" if approved else "rejected"}


# ---------------- View as (read-only look inside a panel) ----------------
@router.post("/view-as")
async def start_view_as(body: ViewAsIn, admin: User = Depends(require_admin)):
    """A 30-minute READ-ONLY token for the account behind a company's or distributor's panel. Logged, and the company can see it."""
    oid = parse_object_id(body.id, "Account")
    if body.kind == "company":
        if not await db.companies.find_one({"_id": oid}, {"_id": 1}):
            raise HTTPException(status_code=404, detail="Company not found")
        target, company_id = await db.users.find_one({"role": "company", "company_id": body.id}), body.id
    elif body.kind == "rep":
        rep = await db.reps.find_one({"_id": oid}, {"company_id": 1})
        if not rep:
            raise HTTPException(status_code=404, detail="Representative not found")
        target, company_id = await db.users.find_one({"role": "rep", "rep_id": body.id}), rep["company_id"]
    else:
        if not await db.distributors.find_one({"_id": oid}, {"_id": 1}):
            raise HTTPException(status_code=404, detail="Distributor not found")
        target, company_id = await db.users.find_one({"role": "distributor", "distributor_id": body.id}), ""
    if not target:
        raise HTTPException(status_code=404, detail="This account has no panel login yet. Create the login first.")
    if target.get("status", "active") != "active":
        raise HTTPException(status_code=409, detail="This account is suspended, so it cannot be viewed.")
    token, _ = create_view_as_token(str(target["_id"]), admin.id, company_id)
    await log_audit(admin, "view_as.start", body.kind, body.id, company_id,
                    f"as {target['email']}, read-only, {VIEW_AS_TTL_MINUTES} minutes")
    return {"token": token, "expires_in": VIEW_AS_TTL_MINUTES * 60, "name": target["full_name"], "role": target["role"]}


# ---------------- Distributor authorisations (which distributor serves which company in which PINs) ----------------
async def _auth_doc(auth_id: str) -> dict:
    doc = await db.authorisations.find_one({"_id": parse_object_id(auth_id, "Authorisation")})
    if not doc:
        raise HTTPException(status_code=404, detail="Authorisation not found")
    return doc


async def _auth_rules(company_id: str) -> list[tuple[str, str]]:
    return [(p, str(d["_id"])) async for d in db.authorisations.find({"company_id": company_id}, {"territories": 1}) for p in d.get("territories", [])]


@router.get("/authorisations")
async def list_authorisations(company_id: Optional[str] = Query(None, max_length=40)):
    docs = await db.authorisations.find({"company_id": company_id} if company_id else {}).to_list(2000)
    companies = {str(c["_id"]): c["name"] async for c in db.companies.find({}, {"name": 1})}
    dists = {str(d["_id"]): d["name"] async for d in db.distributors.find({}, {"name": 1})}
    out = [{**Authorisation.from_mongo(d).model_dump(), "company_name": companies.get(d["company_id"], "(removed)"),
            "distributor_name": dists.get(d["distributor_id"], "(removed)")} for d in docs]
    return sorted(out, key=lambda r: (r["company_name"].lower(), r["distributor_name"].lower()))


@router.post("/authorisations", status_code=201)
async def create_authorisation(body: AuthorisationFields, admin: User = Depends(require_admin)):
    company = await _company_doc(body.company_id)
    if not await db.distributors.find_one({"_id": parse_object_id(body.distributor_id, "Distributor")}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Distributor not found")
    if await db.authorisations.find_one({"company_id": body.company_id, "distributor_id": body.distributor_id}):
        raise HTTPException(status_code=409, detail="This distributor is already authorised for this company. Edit that entry instead.")
    clash = find_conflicts(body.territories, await _auth_rules(body.company_id), None)
    if clash:
        raise HTTPException(status_code=409, detail="Already given to another distributor of this company: " + ", ".join(sorted(clash)))
    doc = Authorisation(**body.model_dump())
    res = await db.authorisations.insert_one(doc.to_mongo())
    await log_audit(admin, "authorisation.create", "authorisation", str(res.inserted_id), body.company_id, f"{company['name']}: {', '.join(doc.territories) or 'no PINs yet'}")
    return {"id": str(res.inserted_id)}


@router.put("/authorisations/{auth_id}")
async def update_authorisation(auth_id: str, body: AuthorisationFields, admin: User = Depends(require_admin)):
    old = await _auth_doc(auth_id)
    if (body.company_id, body.distributor_id) != (old["company_id"], old["distributor_id"]):
        raise HTTPException(status_code=400, detail="Company and distributor cannot be changed. Delete this entry and add a new one.")
    clash = find_conflicts(body.territories, await _auth_rules(old["company_id"]), auth_id)
    if clash:
        raise HTTPException(status_code=409, detail="Already given to another distributor of this company: " + ", ".join(sorted(clash)))
    await db.authorisations.update_one({"_id": old["_id"]}, {"$set": {"territories": body.territories, "status": body.status}})
    await log_audit(admin, "authorisation.update", "authorisation", auth_id, old["company_id"], f"{', '.join(body.territories) or 'no PINs'} ({body.status})")
    return {"updated": True}


@router.delete("/authorisations/{auth_id}")
async def delete_authorisation(auth_id: str, admin: User = Depends(require_admin)):
    old = await _auth_doc(auth_id)
    await db.authorisations.delete_one({"_id": old["_id"]})
    await log_audit(admin, "authorisation.delete", "authorisation", auth_id, old["company_id"])
    return {"deleted": True}


# ---------------- Enquiries to representatives (admin sees every one) ----------------
@router.get("/rep-leads")
async def admin_rep_leads(company_id: Optional[str] = Query(None, max_length=40), status: Optional[str] = Query(None, pattern="^(new|contacted|quoted|won|lost)$"),
                          page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100)):
    from catalog import get_settings  # local import: keeps the module's import list short
    filt: dict = {}
    if company_id:
        filt["company_id"] = company_id
    if status:
        filt["lead_status"] = {"$in": ["new", None]} if status == "new" else status
    total = await db.rep_leads.count_documents(filt)
    docs = await db.rep_leads.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    deadline, now = (await get_settings()).lead_response_hours, now_iso()
    summary = summarize(await db.rep_leads.find({"company_id": company_id} if company_id else {}).to_list(5000), deadline, now)
    items = [{"id": str(d["_id"]), "reference": d.get("reference", ""), "created_at": d["created_at"], "company_name": d.get("company_name", ""),
              "rep_name": d.get("rep_name", ""), "product_name": d.get("product_name", ""), "buyer_name": d.get("buyer_name", ""),
              "clinic_or_firm_name": d.get("clinic_or_firm_name", ""), "city": d.get("city", ""), "delivery_pin_code": d.get("delivery_pin_code", ""),
              "phone": d.get("phone", ""), "message": d.get("message", ""), "lead_status": d.get("lead_status") or "new",
              "response_hours": response_hours(d), "history": d.get("lead_history", [])} for d in docs]
    return {"items": items, "summary": summary, "deadline_hours": deadline, **page_meta(total, page, page_size)}
