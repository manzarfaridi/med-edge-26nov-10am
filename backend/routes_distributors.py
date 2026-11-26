# Admin API for distributors and their PIN territories (one exclusive distributor per territory),
# plus manual assignment of orders that had no distributor when they were placed.
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from auth import EMAIL_RE, hash_password, require_admin
from catalog import parse_object_id
from database import db
from models import (AssignDistributorIn, Distributor, DistributorFields, DistributorLoginIn, Order, User,
                    history_event, now_iso)
from territory import find_conflicts

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])


async def _check_conflicts(prefixes: list[str], own_id: Optional[str] = None) -> None:
    """Refuse a prefix that another distributor (active or not) already owns."""
    if not prefixes:
        return
    rules: list[tuple[str, str]] = []
    names: dict[str, str] = {}
    async for doc in db.distributors.find({}, {"name": 1, "territories": 1}):
        owner = str(doc["_id"])
        names[owner] = doc.get("name", "")
        rules.extend((prefix, owner) for prefix in doc.get("territories", []))
    conflicts = find_conflicts(prefixes, rules, own_id)
    if conflicts:
        detail = "; ".join(f"{prefix} already belongs to {names.get(owner, 'another distributor')}"
                           for prefix, owner in conflicts.items())
        raise HTTPException(status_code=409, detail=f"Territory conflict: {detail}")


@router.get("/distributors")
async def list_distributors():
    docs = await db.distributors.find().sort("name", 1).to_list(500)
    logins = {u["distributor_id"]: u["email"] async for u in db.users.find({"role": "distributor"}, {"email": 1, "distributor_id": 1})}
    return [{**Distributor.from_mongo(d).model_dump(), "login_email": logins.get(str(d["_id"]), "")} for d in docs]


@router.post("/distributors", status_code=201)
async def create_distributor(body: DistributorFields):
    await _check_conflicts(body.territories)
    dist = Distributor(**body.model_dump())
    try:
        res = await db.distributors.insert_one(dist.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Territory conflict: a prefix already belongs to another distributor")
    dist.id = str(res.inserted_id)
    return dist.model_dump()


@router.put("/distributors/{distributor_id}")
async def update_distributor(distributor_id: str, body: DistributorFields):
    oid = parse_object_id(distributor_id, "Distributor")
    await _check_conflicts(body.territories, own_id=distributor_id)
    try:
        doc = await db.distributors.find_one_and_update(
            {"_id": oid}, {"$set": body.model_dump()}, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Territory conflict: a prefix already belongs to another distributor")
    if not doc:
        raise HTTPException(status_code=404, detail="Distributor not found")
    await db.users.update_many({"role": "distributor", "distributor_id": distributor_id},
                               {"$set": {"full_name": body.name, "clinic_or_firm_name": body.name}})
    return Distributor.from_mongo(doc).model_dump()


@router.delete("/distributors/{distributor_id}")
async def delete_distributor(distributor_id: str):
    """Old orders keep the distributor's name; their PINs become unassigned for new orders."""
    res = await db.distributors.delete_one({"_id": parse_object_id(distributor_id, "Distributor")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Distributor not found")
    await db.users.delete_many({"role": "distributor", "distributor_id": distributor_id})  # their login goes too
    return {"deleted": True}


@router.put("/distributors/{distributor_id}/login")
async def set_distributor_login(distributor_id: str, body: DistributorLoginIn):
    """Create the distributor's panel login, or change its email / reset its password."""
    dist_doc = await db.distributors.find_one({"_id": parse_object_id(distributor_id, "Distributor")})
    if not dist_doc:
        raise HTTPException(status_code=404, detail="Distributor not found")
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    existing = await db.users.find_one({"role": "distributor", "distributor_id": distributor_id})
    clash = await db.users.find_one({"email": email})
    if clash and (not existing or clash["_id"] != existing["_id"]):
        raise HTTPException(status_code=409, detail="This email is already used by another account")
    if existing:
        changes = {"email": email}
        if body.password:
            changes["password_hash"] = hash_password(body.password)
        await db.users.update_one({"_id": existing["_id"]}, {"$set": changes})
        return {"login_email": email, "created": False, "password_changed": bool(body.password)}
    if not body.password:
        raise HTTPException(status_code=400, detail="Set a password (at least 8 characters) for the new login")
    name = dist_doc.get("name", "")
    user = User(full_name=name, clinic_or_firm_name=name, email=email, phone=dist_doc.get("whatsapp_number", ""),
                password_hash=hash_password(body.password), role="distributor", kyc_status="verified",
                distributor_id=distributor_id)
    await db.users.insert_one(user.to_mongo())
    return {"login_email": email, "created": True, "password_changed": True}


@router.post("/orders/{order_id}/assign-distributor")
async def assign_distributor(order_id: str, body: AssignDistributorIn):
    """Manually route an order (typically one saved as 'unassigned') to a distributor."""
    dist_doc = await db.distributors.find_one({"_id": parse_object_id(body.distributor_id, "Distributor")})
    if not dist_doc:
        raise HTTPException(status_code=404, detail="Distributor not found")
    dist = Distributor.from_mongo(dist_doc)
    if dist.status != "active":
        raise HTTPException(status_code=400, detail="This distributor is inactive")
    doc = await db.orders_ledger.find_one_and_update(
        {"_id": parse_object_id(order_id, "Order")},
        {"$set": {"routing_status": "routed", "distributor_id": dist.id, "distributor_name": dist.name,
                  "lead_status": "new", "routed_at": now_iso(), "first_response_at": None},
         "$push": {"lead_history": history_event("Admin", "assigned", f"Assigned to {dist.name}")}},
        return_document=ReturnDocument.AFTER)
    if not doc:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"order": Order.from_mongo(doc).model_dump(),
            "distributor": {"id": dist.id, "name": dist.name, "whatsapp_number": dist.whatsapp_number}}
