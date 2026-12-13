# Admin lead monitoring: overdue leads + reminders, weekly report, CSV export of every lead.
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pymongo import ReturnDocument

from auth import require_admin
from catalog import get_settings, parse_object_id
from database import db
from models import Order, history_event, now_iso
from reports import (IST, build_rep_weekly_report, build_weekly_report, hours_waiting, is_overdue, leads_csv, rep_lead_overdue, rep_leads_csv,
                     week_bounds)

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])

MAX_EXPORT_ROWS = 20000


def _utc_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


@router.get("/reports/overdue")
async def overdue_leads():
    """Leads still 'new' after the response deadline, oldest first (these are the ones to chase)."""
    deadline = (await get_settings()).lead_response_hours
    now = datetime.now(timezone.utc)
    docs = await db.orders_ledger.find(
        {"routing_status": "routed", "lead_status": {"$in": ["new", None]}}).sort("created_at", 1).to_list(1000)
    items = []
    for d in docs:
        if is_overdue(d, now, deadline):
            out = Order.from_mongo(d).model_dump()
            out["hours_waiting"] = round(hours_waiting(d, now) or 0, 1)
            items.append(out)
    items.sort(key=lambda o: -o["hours_waiting"])
    rep_items = []  # enquiries sent to company representatives ("Contact rep") that nobody has answered in time
    for d in await db.rep_leads.find({"lead_status": {"$in": ["new", None]}}).sort("created_at", 1).to_list(1000):
        if rep_lead_overdue(d, now, deadline):
            rep_items.append({"id": str(d["_id"]), "reference": d.get("reference", ""), "company_name": d.get("company_name", ""), "rep_name": d.get("rep_name", ""),
                              "buyer_name": d.get("buyer_name", ""), "clinic_or_firm_name": d.get("clinic_or_firm_name", ""), "city": d.get("city", ""),
                              "delivery_pin_code": d.get("delivery_pin_code", ""), "product_name": d.get("product_name", ""),
                              "created_at": d.get("created_at"), "hours_waiting": round(hours_waiting(d, now) or 0, 1),
                              "reminder_count": int(d.get("reminder_count") or 0), "last_reminder_at": d.get("last_reminder_at")})
    rep_items.sort(key=lambda o: -o["hours_waiting"])
    return {"deadline_hours": deadline, "count": len(items), "items": items, "rep_count": len(rep_items), "rep_items": rep_items}


@router.post("/rep-leads/{lead_id}/reminder")
async def log_rep_reminder(lead_id: str):
    """Records that the admin is reminding a representative (the WhatsApp message itself is opened by the admin's browser)."""
    oid = parse_object_id(lead_id, "Enquiry")
    doc = await db.rep_leads.find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    if (doc.get("lead_status") or "new") != "new":
        raise HTTPException(status_code=409, detail="The representative has already responded to this enquiry")
    rep = await db.reps.find_one({"_id": parse_object_id(doc["rep_id"], "Representative")})
    if not rep:
        raise HTTPException(status_code=404, detail="This representative no longer exists")
    count = int(doc.get("reminder_count") or 0) + 1
    updated = await db.rep_leads.find_one_and_update(
        {"_id": oid}, {"$set": {"reminder_count": count, "last_reminder_at": now_iso()},
                       "$push": {"lead_history": history_event("Admin", "reminder", f"Reminder #{count} sent on WhatsApp")}},
        return_document=ReturnDocument.AFTER)
    return {"lead": {"id": str(updated["_id"]), "reference": updated.get("reference", ""), "reminder_count": count},
            "rep": {"id": str(rep["_id"]), "name": rep.get("name", ""), "whatsapp": rep.get("whatsapp", ""), "phone": rep.get("phone", "")}}


@router.post("/orders/{order_id}/reminder")
async def log_reminder(order_id: str):
    """Records that the admin is reminding the distributor (the WhatsApp message itself is opened by the admin's browser)."""
    oid = parse_object_id(order_id, "Order")
    doc = await db.orders_ledger.find_one({"_id": oid})
    if not doc or doc.get("routing_status") != "routed" or not doc.get("distributor_id"):
        raise HTTPException(status_code=404, detail="This order is not routed to a distributor")
    if (doc.get("lead_status") or "new") != "new":
        raise HTTPException(status_code=409, detail="The distributor has already responded to this lead")
    dist = await db.distributors.find_one({"_id": parse_object_id(doc["distributor_id"], "Distributor")})
    if not dist:
        raise HTTPException(status_code=404, detail="This distributor no longer exists. Assign the order to another distributor.")
    count = int(doc.get("reminder_count") or 0) + 1
    updated = await db.orders_ledger.find_one_and_update(
        {"_id": oid}, {"$set": {"reminder_count": count, "last_reminder_at": now_iso()},
                       "$push": {"lead_history": history_event("Admin", "reminder", f"Reminder #{count} sent on WhatsApp")}},
        return_document=ReturnDocument.AFTER)
    return {"order": Order.from_mongo(updated).model_dump(),
            "distributor": {"id": str(dist["_id"]), "name": dist.get("name", ""), "whatsapp_number": dist.get("whatsapp_number", "")}}


@router.get("/reports/weekly")
async def weekly_report(weeks_ago: int = Query(1, ge=0, le=26)):
    """Monday-Sunday (IST) report: per distributor and in total. weeks_ago=0 is the week so far, 1 is last week."""
    settings = await get_settings()
    now = datetime.now(timezone.utc)
    start, end = week_bounds(weeks_ago, now)
    window = {"$gte": _utc_iso(start), "$lt": _utc_iso(end)}
    docs = await db.orders_ledger.find({"$or": [{"routed_at": window}, {"created_at": window}]}).to_list(MAX_EXPORT_ROWS)
    names = {str(d["_id"]): d.get("name", "") async for d in db.distributors.find({"status": "active"}, {"name": 1})}
    report = build_weekly_report(docs, names, start, end, now, settings.lead_response_hours)
    rep_docs = await db.rep_leads.find({"$or": [{"routed_at": window}, {"created_at": window}]}).to_list(MAX_EXPORT_ROWS)
    companies = {str(c["_id"]): c.get("name", "") async for c in db.companies.find({}, {"name": 1})}
    reps = {str(r["_id"]): {"name": r.get("name", ""), "company": companies.get(r.get("company_id", ""), "")}
            async for r in db.reps.find({"status": "active"}, {"name": 1, "company_id": 1})}
    return {**report, "reps": build_rep_weekly_report(rep_docs, reps, start, end, now, settings.lead_response_hours)}


@router.get("/reports/leads.csv")
async def export_leads(date_from: Optional[date] = None, date_to: Optional[date] = None,
                       distributor_id: Optional[str] = Query(None, max_length=40),
                       lead: Optional[Literal["new", "contacted", "quoted", "won", "lost"]] = None,
                       routing: Optional[Literal["routed", "unassigned", "legacy"]] = None):
    """Every order as a spreadsheet, newest first. Dates are Indian dates, both ends included."""
    filt: dict = {}
    if date_from or date_to:
        window: dict = {}
        if date_from:
            window["$gte"] = _utc_iso(datetime.combine(date_from, time.min, IST))
        if date_to:
            window["$lt"] = _utc_iso(datetime.combine(date_to + timedelta(days=1), time.min, IST))
        filt["created_at"] = window
    if distributor_id:
        filt["distributor_id"] = distributor_id
    if lead:
        filt["lead_status"] = {"$in": ["new", None]} if lead == "new" else lead
        filt["routing_status"] = "routed"
    if routing:
        filt["routing_status"] = routing
    docs = await db.orders_ledger.find(filt).sort("created_at", -1).to_list(MAX_EXPORT_ROWS)
    stamp = datetime.now(IST).strftime("%Y%m%d-%H%M")
    return Response(content="﻿" + leads_csv(docs), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="med-edge-leads-{stamp}.csv"'})


@router.get("/reports/rep-leads.csv")
async def export_rep_leads(date_from: Optional[date] = None, date_to: Optional[date] = None, company_id: Optional[str] = Query(None, max_length=40)):
    """Every enquiry sent to a company representative, newest first. Dates are Indian dates, both ends included."""
    filt: dict = {}
    if date_from or date_to:
        window: dict = {}
        if date_from:
            window["$gte"] = _utc_iso(datetime.combine(date_from, time.min, IST))
        if date_to:
            window["$lt"] = _utc_iso(datetime.combine(date_to + timedelta(days=1), time.min, IST))
        filt["created_at"] = window
    if company_id:
        filt["company_id"] = company_id
    docs = await db.rep_leads.find(filt).sort("created_at", -1).to_list(MAX_EXPORT_ROWS)
    stamp = datetime.now(IST).strftime("%Y%m%d-%H%M")
    return Response(content="\ufeff" + rep_leads_csv(docs), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="med-edge-rep-enquiries-{stamp}.csv"'})
