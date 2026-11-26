# Unit tests for lead reporting (pure logic, no server or database):
#   python -m pytest -c /dev/null backend/tests/test_reports.py
import csv
import io
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from reports import (IST, build_weekly_report, hours_waiting, is_overdue, lead_clock_start,  # noqa: E402
                     leads_csv, week_bounds)

UTC = timezone.utc
NOW = datetime(2026, 11, 25, 10, 0, tzinfo=UTC)  # Wednesday 15:30 IST


def iso(dt):
    return dt.isoformat()


def order(ref="MED-1", routed_hours_ago=1.0, status="new", dist="d1", routing="routed", responded_after=None, **extra):
    routed = NOW - timedelta(hours=routed_hours_ago)
    doc = {"order_reference_no": ref, "routing_status": routing, "distributor_id": dist, "distributor_name": {"d1": "Gaya Meds", "d2": "Patna Surgicals"}.get(dist, ""),
           "lead_status": status, "routed_at": iso(routed), "created_at": iso(routed), "buyer_name": "Dr A", "clinic_or_firm_name": "City Hospital",
           "city": "Gaya", "delivery_pin_code": "823001", "phone": "9876543210", "items_json": [{"product_name": "Silk 2-0", "quantity": 12}],
           "total_quantity": 12, "approval_status": "pending_approval", "total_amount": 1194.0}
    if responded_after is not None:
        doc["first_response_at"] = iso(routed + timedelta(hours=responded_after))
    doc.update(extra)
    return doc


# ---------- overdue ----------
def test_overdue_only_when_new_routed_and_past_deadline():
    assert is_overdue(order(routed_hours_ago=7), NOW, 6)
    assert is_overdue(order(routed_hours_ago=6), NOW, 6)            # exactly at the deadline counts
    assert not is_overdue(order(routed_hours_ago=5.9), NOW, 6)
    assert not is_overdue(order(routed_hours_ago=48, status="contacted"), NOW, 6)
    assert not is_overdue(order(routed_hours_ago=48, routing="unassigned"), NOW, 6)


def test_old_orders_without_lead_fields_count_as_new_and_use_created_at():
    legacy = order(routed_hours_ago=10)
    del legacy["lead_status"]
    del legacy["routed_at"]
    assert lead_clock_start(legacy) == NOW - timedelta(hours=10)
    assert is_overdue(legacy, NOW, 6)
    assert round(hours_waiting(legacy, NOW)) == 10


# ---------- weeks ----------
def test_week_bounds_are_monday_to_monday_in_ist():
    start, end = week_bounds(0, NOW)
    assert start.astimezone(IST) == datetime(2026, 11, 23, 0, 0, tzinfo=IST)   # Monday
    assert end - start == timedelta(days=7)
    last_start, last_end = week_bounds(1, NOW)
    assert last_end == start and last_start.astimezone(IST).weekday() == 0


def test_week_boundary_uses_indian_time_not_utc():
    # Sunday 23:00 UTC is already Monday 04:30 IST: it belongs to the NEW week
    sunday_night_utc = datetime(2026, 11, 29, 23, 0, tzinfo=UTC)
    start, _ = week_bounds(0, sunday_night_utc)
    assert start.astimezone(IST).date().isoformat() == "2026-11-30"


# ---------- weekly report ----------
def test_weekly_report_counts_rates_and_silent_distributors():
    start, end = week_bounds(0, NOW)
    orders = [
        order("MED-1", 30, "won", responded_after=2),
        order("MED-2", 20, "quoted", responded_after=4, reminder_count=1),
        order("MED-3", 10, "new"),                                  # overdue (>= 6 h)
        order("MED-4", 2, "new"),                                   # new but still inside the deadline
        order("MED-5", 5, "new", dist="d2", routing="routed"),
        order("MED-6", 3, "new", dist=None, routing="unassigned"),
        order("MED-OLD", 24 * 30, "won", responded_after=1),        # a month ago: outside this week
    ]
    rep = build_weekly_report(orders, {"d1": "Gaya Meds", "d2": "Patna Surgicals", "d3": "Silent Co"}, start, end, NOW, 6)
    rows = {r["name"]: r for r in rep["rows"]}
    gaya = rows["Gaya Meds"]
    assert (gaya["received"], gaya["responded"], gaya["won"], gaya["quoted"], gaya["unanswered"], gaya["overdue"]) == (4, 2, 1, 1, 2, 1)
    assert gaya["response_rate"] == 50 and gaya["avg_response_hours"] == 3.0 and gaya["reminders"] == 1
    assert rows["Patna Surgicals"]["received"] == 1 and rows["Patna Surgicals"]["response_rate"] == 0
    silent = rows["Silent Co"]
    assert silent["received"] == 0 and silent["response_rate"] is None and silent["avg_response_hours"] is None
    assert rep["totals"]["received"] == 5 and rep["totals"]["overdue"] == 1 and rep["totals"]["responded"] == 2
    assert rep["unassigned_enquiries"] == 1
    assert rep["week_start"] == "2026-11-23" and rep["week_end"] == "2026-11-29"
    assert [r["name"] for r in rep["rows"]][0] == "Gaya Meds"       # busiest first


def test_report_keeps_leads_of_a_removed_distributor():
    start, end = week_bounds(0, NOW)
    rep = build_weekly_report([order("MED-9", 3, "won", dist="gone", responded_after=1)], {}, start, end, NOW, 6)
    assert rep["rows"][0]["received"] == 1 and rep["totals"]["won"] == 1


# ---------- CSV ----------
def test_csv_has_one_row_per_order_and_blocks_formula_injection():
    evil = order("MED-7", 3, "contacted", responded_after=1.5, buyer_name="=HYPERLINK(\"http://x\")", lead_note="@cmd")
    text = leads_csv([order("MED-1", 3), evil])
    rows = list(csv.reader(io.StringIO(text)))
    assert len(rows) == 3 and rows[0][0] == "Order ref"
    cells = dict(zip(rows[0], rows[2]))
    assert cells["Buyer"].startswith("'=") and cells["Last note"] == "'@cmd"
    assert cells["Response time (hours)"] == "1.5" and cells["Lead status"] == "contacted"
    assert cells["Items"] == "Silk 2-0 x12"
