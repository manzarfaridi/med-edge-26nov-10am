# Lead reporting logic (pure functions, no database): overdue leads, weekly report, CSV export.
#
# Rules
#  - A lead is an order routed to a distributor. Its clock starts at `routed_at` (or `created_at` for orders
#    saved before that field existed).
#  - OVERDUE = still "new" (distributor has not moved it) after the response deadline (site setting, default 6 h).
#  - Weeks run Monday 00:00 to Monday 00:00 in Indian time (IST); India has no daylight saving.
import csv
import io
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional

IST = timezone(timedelta(hours=5, minutes=30))
STATUSES = ("new", "contacted", "quoted", "won", "lost")


def parse_iso(value) -> Optional[datetime]:
    """ISO text -> aware datetime (naive values are taken as UTC). None for empty or unreadable input."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def lead_clock_start(order: dict) -> Optional[datetime]:
    return parse_iso(order.get("routed_at")) or parse_iso(order.get("created_at"))


def lead_status_of(order: dict) -> str:
    """Orders saved before lead tracking have no status: they count as new."""
    status = order.get("lead_status") or "new"
    return status if status in STATUSES else "new"


def hours_waiting(order: dict, now: datetime) -> Optional[float]:
    start = lead_clock_start(order)
    return None if start is None else max((now - start).total_seconds() / 3600, 0.0)


def is_overdue(order: dict, now: datetime, deadline_hours: float) -> bool:
    if order.get("routing_status") != "routed" or lead_status_of(order) != "new":
        return False
    waited = hours_waiting(order, now)
    return waited is not None and waited >= deadline_hours


def week_bounds(weeks_ago: int, now: datetime) -> tuple[datetime, datetime]:
    """(start, end) of an IST week as UTC datetimes. weeks_ago=0 is the current week, 1 is last week."""
    local = now.astimezone(IST)
    monday = (local - timedelta(days=local.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    start = monday - timedelta(weeks=weeks_ago)
    return start.astimezone(timezone.utc), (start + timedelta(days=7)).astimezone(timezone.utc)


def _blank_row(distributor_id: str, name: str) -> dict:
    return {"distributor_id": distributor_id, "name": name, "received": 0, "responded": 0, "response_rate": None,
            "avg_response_hours": None, "unanswered": 0, "overdue": 0, "contacted": 0, "quoted": 0, "won": 0,
            "lost": 0, "reminders": 0, "_response_hours": []}


def _finish(row: dict) -> dict:
    hours = row.pop("_response_hours")
    row["response_rate"] = round(row["responded"] * 100 / row["received"]) if row["received"] else None
    row["avg_response_hours"] = round(sum(hours) / len(hours), 1) if hours else None
    return row


def build_weekly_report(orders: Iterable[dict], distributors: dict[str, str], start: datetime, end: datetime,
                        now: datetime, deadline_hours: float) -> dict:
    """One row per distributor (including ones with no leads, so silent ones are visible) plus totals.

    `orders` are raw order documents; only those whose lead clock starts inside [start, end) are counted.
    Statuses are the CURRENT status of those leads, so a report re-run later shows how they ended up.
    """
    rows: dict[str, dict] = {did: _blank_row(did, name) for did, name in distributors.items()}
    total = _blank_row("", "All distributors")
    unassigned = 0
    for order in orders:
        began = lead_clock_start(order)
        if began is None or not (start <= began < end):
            continue
        if order.get("routing_status") == "unassigned":
            unassigned += 1
            continue
        if order.get("routing_status") != "routed":
            continue
        did = order.get("distributor_id") or ""
        row = rows.setdefault(did, _blank_row(did, order.get("distributor_name") or "Removed distributor"))
        status = lead_status_of(order)
        first = parse_iso(order.get("first_response_at"))
        for target in (row, total):
            target["received"] += 1
            target[status if status != "new" else "unanswered"] += 1
            target["reminders"] += int(order.get("reminder_count") or 0)
            if first:
                target["responded"] += 1
                target["_response_hours"].append(max((first - began).total_seconds() / 3600, 0.0))
            if is_overdue(order, now, deadline_hours):
                target["overdue"] += 1
    ordered = sorted((_finish(r) for r in rows.values()), key=lambda r: (-r["received"], r["name"].lower()))
    return {"week_start": start.astimezone(IST).date().isoformat(),
            "week_end": (end.astimezone(IST) - timedelta(days=1)).date().isoformat(),
            "deadline_hours": deadline_hours, "rows": ordered, "totals": _finish(total),
            "unassigned_enquiries": unassigned}


# ---------------- Representative enquiries ("Contact rep") ----------------
# Same rules as distributor leads, but an enquiry to a representative has no routing_status:
# it starts when the buyer pressed Contact rep and is overdue while it is still "new" after the deadline.
def rep_lead_overdue(lead: dict, now: datetime, deadline_hours: float) -> bool:
    if lead_status_of(lead) != "new":
        return False
    waited = hours_waiting(lead, now)
    return waited is not None and waited >= deadline_hours


def _blank_rep_row(rep_id: str, name: str, company: str) -> dict:
    row = _blank_row("", name)
    del row["distributor_id"]
    return {"rep_id": rep_id, "company": company, **row}


def build_rep_weekly_report(leads: Iterable[dict], reps: dict[str, dict], start: datetime, end: datetime,
                            now: datetime, deadline_hours: float) -> dict:
    """One row per ACTIVE representative (including ones with no enquiries, so silent reps are visible) plus totals.

    `reps` maps rep id -> {"name", "company"}. Only enquiries whose clock starts inside [start, end) are counted.
    """
    rows = {rid: _blank_rep_row(rid, info.get("name", ""), info.get("company", "")) for rid, info in reps.items()}
    total = _blank_rep_row("", "All representatives", "")
    for lead in leads:
        began = lead_clock_start(lead)
        if began is None or not (start <= began < end):
            continue
        rid = lead.get("rep_id") or ""
        row = rows.setdefault(rid, _blank_rep_row(rid, lead.get("rep_name") or "Removed representative", lead.get("company_name") or ""))
        status = lead_status_of(lead)
        first = parse_iso(lead.get("first_response_at"))
        for target in (row, total):
            target["received"] += 1
            target[status if status != "new" else "unanswered"] += 1
            target["reminders"] += int(lead.get("reminder_count") or 0)
            if first:
                target["responded"] += 1
                target["_response_hours"].append(max((first - began).total_seconds() / 3600, 0.0))
            if rep_lead_overdue(lead, now, deadline_hours):
                target["overdue"] += 1
    ordered = sorted((_finish(r) for r in rows.values()), key=lambda r: (-r["received"], r["name"].lower()))
    return {"rows": ordered, "totals": _finish(total)}


REP_LEAD_COLUMNS = ["Enquiry ref", "Placed (IST)", "Company", "Representative", "Lead status", "First response (IST)", "Response time (hours)",
                    "Reminders sent", "Last note", "Buyer", "Firm", "City", "Delivery PIN", "Phone", "Product", "Buyer's message"]


def rep_leads_csv(leads: Iterable[dict]) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(REP_LEAD_COLUMNS)
    for l in leads:
        began, first = lead_clock_start(l), parse_iso(l.get("first_response_at"))
        response = round(max((first - began).total_seconds() / 3600, 0.0), 1) if first and began else ""
        row = [l.get("reference"), _local(l.get("created_at")), l.get("company_name"), l.get("rep_name"), lead_status_of(l), _local(l.get("first_response_at")),
               response, l.get("reminder_count", 0), l.get("lead_note"), l.get("buyer_name"), l.get("clinic_or_firm_name"), l.get("city"),
               l.get("delivery_pin_code"), l.get("phone"), l.get("product_name"), l.get("message")]
        writer.writerow([csv_safe(c) for c in row])
    return out.getvalue()


# ---------------- CSV export ----------------
def csv_safe(value) -> str:
    """Stops spreadsheet formula injection: a cell starting with = + - @ would be run as a formula by Excel."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def _local(value) -> str:
    dt = parse_iso(value)
    return dt.astimezone(IST).strftime("%Y-%m-%d %H:%M") if dt else ""


LEAD_COLUMNS = ["Order ref", "Placed (IST)", "Sent to distributor (IST)", "Routing", "Distributor", "Lead status",
                "First response (IST)", "Response time (hours)", "Reminders sent", "Last note", "Buyer", "Firm", "City",
                "Delivery PIN", "Phone", "Items", "Total qty", "Approval", "Order value (INR)"]


def leads_csv(orders: Iterable[dict]) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(LEAD_COLUMNS)
    for o in orders:
        began, first = lead_clock_start(o), parse_iso(o.get("first_response_at"))
        response = round(max((first - began).total_seconds() / 3600, 0.0), 1) if first and began else ""
        items = "; ".join(f"{i.get('product_name', '')} x{i.get('quantity', 0)}" for i in o.get("items_json", []))
        row = [o.get("order_reference_no"), _local(o.get("created_at")), _local(o.get("routed_at")),
               o.get("routing_status"), o.get("distributor_name"), lead_status_of(o) if o.get("routing_status") == "routed" else "",
               _local(o.get("first_response_at")), response, o.get("reminder_count", 0), o.get("lead_note"),
               o.get("buyer_name"), o.get("clinic_or_firm_name"), o.get("city"), o.get("delivery_pin_code"),
               o.get("phone"), items, o.get("total_quantity"), o.get("approval_status"), o.get("total_amount")]
        writer.writerow([csv_safe(c) for c in row])
    return out.getvalue()
