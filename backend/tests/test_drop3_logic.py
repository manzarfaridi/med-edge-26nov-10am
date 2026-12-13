# Drop 3 logic tests: response statistics and PIN matching for representatives and authorised distributors.
# Pure Python:  python -m unittest tests.test_drop3_logic -v
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import enquiry_stats as es  # noqa: E402
from territory import find_conflicts, match_distributor  # noqa: E402

T0 = "2026-11-26T10:00:00+00:00"


def lead(status="new", routed=T0, first=None, created=None):
    return {"lead_status": status, "routed_at": routed, "first_response_at": first, "created_at": created or routed}


class ResponseHoursTests(unittest.TestCase):
    def test_hours_from_routing_to_first_response(self):
        self.assertEqual(es.response_hours(lead("contacted", first="2026-11-26T13:30:00+00:00")), 3.5)

    def test_no_response_or_bad_dates_give_none(self):
        self.assertIsNone(es.response_hours(lead()))
        self.assertIsNone(es.response_hours({"routed_at": "garbage", "first_response_at": T0}))
        self.assertIsNone(es.response_hours({}))

    def test_falls_back_to_created_at_and_never_goes_negative(self):
        row = {"routed_at": None, "created_at": T0, "first_response_at": "2026-11-26T12:00:00+00:00"}
        self.assertEqual(es.response_hours(row), 2.0)
        self.assertEqual(es.response_hours(lead("contacted", first="2026-11-26T09:00:00+00:00")), 0.0)


class SummarizeTests(unittest.TestCase):
    NOW = "2026-11-26T20:00:00+00:00"   # 10 hours after T0

    def test_counts_average_and_overdue(self):
        rows = [lead("new"), lead("new", routed="2026-11-26T18:00:00+00:00"),            # first is 10h old (overdue at 6h), second is 2h old
                lead("contacted", first="2026-11-26T12:00:00+00:00"), lead("won", first="2026-11-26T16:00:00+00:00"), lead("lost", first=T0)]
        out = es.summarize(rows, 6, self.NOW)
        self.assertEqual(out["total"], 5)
        self.assertEqual(out["by_status"], {"new": 2, "contacted": 1, "quoted": 0, "won": 1, "lost": 1})
        self.assertEqual(out["responded"], 3)
        self.assertEqual(out["avg_response_hours"], 2.7)   # (2 + 6 + 0) / 3
        self.assertEqual(out["overdue"], 1)

    def test_overdue_starts_exactly_at_the_deadline(self):
        self.assertEqual(es.summarize([lead("new")], 10, self.NOW)["overdue"], 1)
        self.assertEqual(es.summarize([lead("new")], 11, self.NOW)["overdue"], 0)

    def test_a_responded_lead_is_never_overdue(self):
        self.assertEqual(es.summarize([lead("contacted", first="2026-11-26T11:00:00+00:00")], 1, self.NOW)["overdue"], 0)

    def test_old_rows_without_status_count_as_new_and_empty_is_safe(self):
        out = es.summarize([{"created_at": T0}, {"lead_status": None, "created_at": T0}, {"lead_status": "weird", "created_at": T0}], 6, self.NOW)
        self.assertEqual(out["by_status"]["new"], 3)
        empty = es.summarize([], 6, self.NOW)
        self.assertEqual((empty["total"], empty["avg_response_hours"], empty["overdue"]), (0, None, 0))


class PinMatchingTests(unittest.TestCase):
    def test_longest_prefix_wins_for_reps_and_authorised_distributors(self):
        rules = [("82", "wide"), ("823", "narrow")]
        self.assertEqual(match_distributor("823001", rules), "narrow")
        self.assertEqual(match_distributor("824001", rules), "wide")
        self.assertIsNone(match_distributor("110001", rules))

    def test_each_company_has_its_own_rules(self):
        company_a = [("823", "dist_a")]
        company_b = [("823", "dist_b")]
        self.assertEqual(match_distributor("823001", company_a), "dist_a")
        self.assertEqual(match_distributor("823001", company_b), "dist_b")        # same PIN, different company, different distributor
        self.assertEqual(find_conflicts(["823"], company_a, own_id="dist_a"), {})
        self.assertEqual(find_conflicts(["823"], company_a), {"823": "dist_a"})   # a second distributor in the SAME company is refused


if __name__ == "__main__":
    unittest.main()
