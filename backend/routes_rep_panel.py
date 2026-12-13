# Representative panel API (/api/rep/...). A rep sees ONLY the enquiries sent to them (no prices exist on them),
# and moves each one through contacted -> quoted -> won / lost. All reads and writes go through CompanyScope AND
# the rep's own id, so a rep cannot see another rep's leads, even inside the same company.
import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from catalog import get_settings, page_meta, parse_object_id
from database import db
from enquiry_stats import response_hours
from models import LeadStatusIn, Rep, history_event, now_iso
from panel_auth import rep_feature, require_rep
from scope import CompanyScope

router = APIRouter(prefix="/api/rep")
STATUSES = ("new", "contacted", "quoted", "won", "lost")


def rep_lead_out(d: dict) -> dict:
    return {"id": str(d["_id"]), "reference": d.get("reference", ""), "created_at": d.get("created_at"), "product_name": d.get("product_name", ""),
            "buyer_name": d.get("buyer_name", ""), "clinic_or_firm_name": d.get("clinic_or_firm_name", ""), "city": d.get("city", ""),
            "delivery_pin_code": d.get("delivery_pin_code", ""), "phone": d.get("phone", ""), "message": d.get("message", ""),
            "lead_status": d.get("lead_status") or "new", "lead_note": d.get("lead_note", ""), "first_response_at": d.get("first_response_at"),
            "response_hours": response_hours(d), "history": d.get("lead_history", []), "buyer_kyc_verified": True}  # only KYC-verified buyers can contact a rep


@router.get("/me")
async def rep_me(rep: Rep = Depends(require_rep)):
    company = await db.companies.find_one({"_id": parse_object_id(rep.company_id, "Company")}, {"name": 1})
    return {"id": rep.id, "name": rep.name, "company_name": company["name"] if company else "", "designation": rep.designation,
            "territories": rep.territories, "features": {"view_leads": bool((rep.features or {}).get("view_leads", True))},
            "response_deadline_hours": (await get_settings()).lead_response_hours}


@router.get("/leads")
async def list_leads(status: Optional[Literal["new", "contacted", "quoted", "won", "lost"]] = None, q: Optional[str] = Query(None, max_length=60),
                     page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100), rep: Rep = Depends(rep_feature("view_leads"))):
    scope = CompanyScope(db.rep_leads, rep.company_id)
    base = {"rep_id": rep.id}
    filt = dict(base)
    if status:
        filt["lead_status"] = {"$in": ["new", None]} if status == "new" else status
    if q and q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        filt["$or"] = [{"reference": rx}, {"buyer_name": rx}, {"clinic_or_firm_name": rx}, {"city": rx}, {"delivery_pin_code": rx}, {"product_name": rx}]
    total = await scope.count(filt)
    docs = await scope.find(filt).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    counts = {s: 0 for s in STATUSES}
    async for g in db.rep_leads.aggregate([{"$match": {"company_id": rep.company_id, **base}}, {"$group": {"_id": "$lead_status", "n": {"$sum": 1}}}]):
        counts[g["_id"] if g["_id"] in counts else "new"] += g["n"]
    return {"items": [rep_lead_out(d) for d in docs], "counts": counts, **page_meta(total, page, page_size)}


@router.post("/leads/{lead_id}/status")
async def update_lead(lead_id: str, body: LeadStatusIn, rep: Rep = Depends(rep_feature("view_leads"))):
    scope, oid, now = CompanyScope(db.rep_leads, rep.company_id), parse_object_id(lead_id, "Enquiry"), now_iso()
    changes: dict = {"lead_status": body.status}
    if body.note:
        changes["lead_note"] = body.note
    res = await scope.update_one({"_id": oid, "rep_id": rep.id}, {"$set": changes, "$push": {"lead_history": history_event(rep.name, f"status:{body.status}", body.note)}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    await scope.update_one({"_id": oid, "first_response_at": None}, {"$set": {"first_response_at": now}})  # the first move off "new" = response time
    return rep_lead_out(await scope.find_one({"_id": oid}))
