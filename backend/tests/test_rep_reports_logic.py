# Representative enquiries in the weekly report, overdue list and CSV export. Pure Python:
#   python -m unittest tests.test_rep_reports_logic -v
import csv
import io
import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import reports as r  # noqa: E402

START = datetime(2026, 11, 23, 0, 0, tzinfo=timezone.utc)
END = datetime(2026, 11, 30, 0, 0, tzinfo=timezone.utc)
NOW = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)
REPS = {"r1": {"name": "Amit Kumar", "company": "Ethicon"}, "r2": {"name": "Silent Rep", "company": "Ethicon"}, "r3": {"name": "Other Rep", "company": "Medtronic"}}


def lead(rep_id="r1", status="new", routed="2026-11-25T08:00:00+00:00", first=None, reminders=0, **extra):
    return {"rep_id": rep_id, "rep_name": REPS.get(rep_id, {}).get("name", "Gone"), "company_name": REPS.get(rep_id, {}).get("company", ""), "lead_status": status,
            "routed_at": routed, "created_at": routed, "first_response_at": first, "reminder_count": reminders, **extra}


class OverdueTests(unittest.TestCase):
    def test_new_enquiry_is_overdue_exactly_at_the_deadline(self):
        old = lead(routed="2026-11-28T06:00:00+00:00")  # 6 hours before NOW
        self.assertTrue(r.rep_lead_overdue(old, NOW, 6))
        self.assertFalse(r.rep_lead_overdue(old, NOW, 7))

    def test_answered_enquiries_are_never_overdue(self):
        for status in ("contacted", "quoted", "won", "lost"):
            self.assertFalse(r.rep_lead_overdue(lead(status=status, routed="2026-11-01T00:00:00+00:00"), NOW, 1), status)

    def test_old_rows_without_status_count_as_new(self):
        self.assertTrue(r.rep_lead_overdue({"created_at": "2026-11-01T00:00:00+00:00"}, NOW, 6))


class WeeklyRepReportTests(unittest.TestCase):
    def build(self, leads):
        return r.build_rep_weekly_report(leads, REPS, START, END, NOW, 6)

    def test_counts_rates_and_averages(self):
        leads = [lead("r1", "contacted", first="2026-11-25T10:00:00+00:00", reminders=1),   # answered in 2 h
                 lead("r1", "won", first="2026-11-25T14:00:00+00:00"),                       # answered in 6 h
                 lead("r1", "new"), lead("r3", "lost", first="2026-11-26T09:00:00+00:00", routed="2026-11-26T08:00:00+00:00")]
        out = self.build(leads)
        rows = {x["rep_id"]: x for x in out["rows"]}
        self.assertEqual((rows["r1"]["received"], rows["r1"]["responded"], rows["r1"]["response_rate"], rows["r1"]["avg_response_hours"]), (3, 2, 67, 4.0))
        self.assertEqual((rows["r1"]["contacted"], rows["r1"]["won"], rows["r1"]["unanswered"], rows["r1"]["overdue"], rows["r1"]["reminders"]), (1, 1, 1, 1, 1))
        self.assertEqual(rows["r1"]["company"], "Ethicon")
        self.assertEqual((rows["r3"]["lost"], rows["r3"]["avg_response_hours"]), (1, 1.0))
        t = out["totals"]
        self.assertEqual((t["received"], t["responded"], t["overdue"], t["reminders"]), (4, 3, 1, 1))
        self.assertNotIn("_response_hours", t)

    def test_a_silent_rep_is_listed_with_zero(self):
        out = self.build([lead("r1")])
        silent = [x for x in out["rows"] if x["rep_id"] == "r2"][0]
        self.assertEqual((silent["received"], silent["response_rate"], silent["avg_response_hours"]), (0, None, None))

    def test_only_this_weeks_enquiries_count(self):
        out = self.build([lead("r1", routed="2026-11-20T08:00:00+00:00"), lead("r1", routed="2026-11-30T00:00:00+00:00"), lead("r1", routed="2026-11-23T00:00:00+00:00")])
        self.assertEqual(out["totals"]["received"], 1)   # start is included, end is not

    def test_a_removed_or_inactive_rep_still_shows_its_enquiries(self):
        out = self.build([lead("gone")])
        row = [x for x in out["rows"] if x["rep_id"] == "gone"][0]
        self.assertEqual((row["name"], row["received"]), ("Gone", 1))

    def test_empty_week(self):
        out = self.build([])
        self.assertEqual((out["totals"]["received"], out["totals"]["response_rate"], len(out["rows"])), (0, None, 3))


class RepCsvTests(unittest.TestCase):
    def test_columns_and_response_time(self):
        text = r.rep_leads_csv([lead("r1", "contacted", first="2026-11-25T10:30:00+00:00", reference="REP-1001", buyer_name="Dr A", product_name="Suture", message="Need it")])
        rows = list(csv.reader(io.StringIO(text)))
        self.assertEqual(rows[0], r.REP_LEAD_COLUMNS)
        row = dict(zip(rows[0], rows[1]))
        self.assertEqual((row["Enquiry ref"], row["Representative"], row["Company"], row["Lead status"], row["Response time (hours)"]), ("REP-1001", "Amit Kumar", "Ethicon", "contacted", "2.5"))
        self.assertEqual(row["Placed (IST)"], "2026-11-25 13:30")   # IST = UTC + 5:30

    def test_spreadsheet_formulas_in_buyer_text_are_neutralised(self):
        text = r.rep_leads_csv([lead(message="=HYPERLINK(\"http://evil\")", buyer_name="+cmd", product_name="@SUM(A1)", clinic_or_firm_name="-1+1")])
        row = list(csv.reader(io.StringIO(text)))[1]
        self.assertTrue(all(not c.startswith(("=", "+", "-", "@")) for c in row))

    def test_empty_export_has_only_the_header(self):
        self.assertEqual(len(list(csv.reader(io.StringIO(r.rep_leads_csv([]))))), 1)


if __name__ == "__main__":
    unittest.main()
