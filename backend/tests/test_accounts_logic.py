# Drop 1 logic tests: roles/feature switches, company isolation layer, migration plan, CSV parsing, audit rows.
# Pure Python (no server, no database), so they run anywhere:  python -m unittest tests.test_accounts_logic -v
import asyncio
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import audit  # noqa: E402
import bulk  # noqa: E402
import company_logic as cl  # noqa: E402
import permissions as perm  # noqa: E402
import scope  # noqa: E402
from territory import find_conflicts  # noqa: E402


def run(coro):
    return asyncio.run(coro)


class FakeCollection:
    """Records what CompanyScope sends to the database."""

    def __init__(self):
        self.calls = []

    async def find_one(self, filt, *a, **k):
        self.calls.append(("find_one", filt)); return {"ok": 1}

    def find(self, filt, *a, **k):
        self.calls.append(("find", filt)); return self

    async def count_documents(self, filt):
        self.calls.append(("count", filt)); return 3

    async def insert_one(self, doc):
        self.calls.append(("insert", doc)); return None

    async def update_one(self, filt, update):
        self.calls.append(("update_one", filt, update)); return None

    async def update_many(self, filt, update):
        self.calls.append(("update_many", filt, update)); return None

    async def delete_one(self, filt):
        self.calls.append(("delete_one", filt)); return None


class PermissionTests(unittest.TestCase):
    def test_staff_roles_cover_every_panel(self):
        for role in ("admin", "distributor", "company", "rep"):
            self.assertTrue(perm.is_staff(role))
        for role in ("free_user", "pro_user", None, ""):
            self.assertFalse(perm.is_staff(role))

    def test_defaults_are_copies(self):
        d = perm.default_features("company")
        d["manage_products"] = False
        self.assertTrue(perm.default_features("company")["manage_products"])

    def test_clean_features_overrides_and_rejects(self):
        out = perm.clean_features("company", {"upload_media": False})
        self.assertFalse(out["upload_media"])
        self.assertTrue(out["manage_products"])
        with self.assertRaises(ValueError):
            perm.clean_features("company", {"fly_to_moon": True})
        with self.assertRaises(ValueError):
            perm.clean_features("company", {"upload_media": "no"})
        with self.assertRaises(ValueError):
            perm.clean_features("distributor", {})

    def test_feature_enabled(self):
        self.assertTrue(perm.feature_enabled("rep", None, "view_leads"))
        self.assertFalse(perm.feature_enabled("rep", {"view_leads": False}, "view_leads"))
        self.assertFalse(perm.feature_enabled("rep", {}, "does_not_exist"))
        self.assertTrue(perm.feature_enabled("rep", {"view_leads": "garbage"}, "view_leads"))  # bad value -> default


class ScopeTests(unittest.TestCase):
    def test_empty_company_never_runs_a_query(self):
        for bad in (None, "", "   ", 5):
            with self.assertRaises(scope.ScopeError):
                scope.scoped_filter(bad, {})
            with self.assertRaises(scope.ScopeError):
                scope.CompanyScope(FakeCollection(), bad)

    def test_forced_company_wins_over_request(self):
        self.assertEqual(scope.scoped_filter("A", {"company_id": "B"})["company_id"], "A")
        self.assertEqual(scope.scoped_filter("A", {"company_id": {"$ne": "A"}})["company_id"], "A")
        # an $or that mentions another company is still ANDed with company A, so it cannot widen the result
        f = scope.scoped_filter("A", {"$or": [{"company_id": "B"}, {"x": 1}]})
        self.assertEqual(f["company_id"], "A")
        self.assertIn("$or", f)

    def test_new_documents_are_stamped(self):
        self.assertEqual(scope.scoped_doc("A", {"name": "x", "company_id": "B"})["company_id"], "A")

    def test_updates_cannot_move_or_replace(self):
        scope.guard_update({"$set": {"name": "x"}})
        for bad in ({"$set": {"company_id": "B"}}, {"$unset": {"company_id": ""}}, {"name": "x"}, {}, None):
            with self.assertRaises(scope.ScopeError):
                scope.guard_update(bad)

    def test_company_scope_always_filters_every_operation(self):
        col = FakeCollection()
        s = scope.CompanyScope(col, "A")

        async def go():
            await s.find_one({"company_id": "B", "name": "p"})
            s.find({"company_id": "B"})
            await s.count({"company_id": "B"})
            await s.insert_one({"name": "p", "company_id": "B"})
            await s.update_one({"company_id": "B"}, {"$set": {"name": "q"}})
            await s.update_many({"company_id": "B"}, {"$set": {"name": "q"}})
            await s.delete_one({"company_id": "B"})
            with self.assertRaises(scope.ScopeError):
                await s.update_one({}, {"$set": {"company_id": "B"}})

        run(go())
        self.assertEqual(len(col.calls), 7)
        for call in col.calls:
            payload = call[1]
            self.assertEqual(payload["company_id"], "A", call)


class CompanyLogicTests(unittest.TestCase):
    def test_slugs(self):
        self.assertEqual(cl.slugify("Johnson & Johnson (Ethicon)"), "johnson-johnson-ethicon")
        self.assertEqual(cl.slugify("***"), "company")
        self.assertEqual(cl.unique_slug("ethicon", {"ethicon", "ethicon-2"}), "ethicon-3")
        self.assertEqual(cl.unique_slug("ethicon", set()), "ethicon")

    def test_spelling_variants_become_one_company(self):
        groups = cl.group_company_names(["Ethicon", "ethicon ", "ETHICON", "Ethicon", "Medtronic", "", None, "  "])
        self.assertEqual([g["key"] for g in groups], ["ethicon", "medtronic"])
        eth = groups[0]
        self.assertEqual(eth["name"], "Ethicon")          # most common spelling
        self.assertEqual(eth["count"], 4)

    def test_plan_skips_existing_and_keeps_slugs_unique(self):
        plan = cl.plan_migration(["Ethicon", "Medtronic", "Medtronic."], {"ethicon": "ethicon"})
        self.assertEqual(plan["already"], ["ethicon"])
        names = {c["name"]: c["slug"] for c in plan["create"]}
        self.assertEqual(names["Medtronic"], "medtronic")
        self.assertEqual(names["Medtronic."], "medtronic-2")   # different key, same slug base
        again = cl.plan_migration(["Ethicon", "Medtronic"], {"ethicon": "ethicon", "medtronic": "medtronic"})
        self.assertEqual(again["create"], [])               # running it twice changes nothing


class BulkTests(unittest.TestCase):
    CSV = "Name,Email,junk\nAlpha Sutures,a@x.com,zzz\n,only@x.com,\nBeta,b@x.com,\n\n"

    def test_rows_errors_and_unknown_columns(self):
        rows, errors = bulk.parse_csv(self.CSV, required=["name"], allowed=["name", "email"])
        self.assertEqual([r[1]["name"] for r in rows], ["Alpha Sutures", "Beta"])
        self.assertNotIn("junk", rows[0][1])
        self.assertEqual(errors, [{"row": 3, "error": "Missing name"}])

    def test_missing_header_and_row_limit(self):
        with self.assertRaises(ValueError):
            bulk.parse_csv("email\nx@y.z\n", required=["name"], allowed=["name"])
        big = "name\n" + "\n".join(f"n{i}" for i in range(6))
        with self.assertRaises(ValueError):
            bulk.parse_csv(big, required=["name"], allowed=["name"], max_rows=5)


class RepTerritoryTests(unittest.TestCase):
    def test_overlap_is_checked_inside_one_company_only(self):
        company_a_rules = [("823", "rep1"), ("8000", "rep2")]
        self.assertEqual(find_conflicts(["823", "824"], company_a_rules), {"823": "rep1"})
        self.assertEqual(find_conflicts(["823"], company_a_rules, own_id="rep1"), {})
        company_b_rules = []                                   # another company's reps are never in the rule list
        self.assertEqual(find_conflicts(["823"], company_b_rules), {})


class AuditTests(unittest.TestCase):
    def test_event_shape_and_limits(self):
        class U:  # stands in for a User
            id = "u1"; full_name = "Admin"; email = "a@x.com"; role = "admin"
        ev = audit.audit_event(**audit.actor_fields(U()), action="company.create", target_type="company",
                               target_id="c1", company_id="c1", detail="x" * 900)
        self.assertEqual(ev["actor_id"], "u1")
        self.assertEqual(ev["actor_role"], "admin")
        self.assertEqual(len(ev["detail"]), 500)
        self.assertTrue(ev["created_at"].endswith("+00:00"))
        self.assertNotIn("password", " ".join(map(str, ev.keys())))


if __name__ == "__main__":
    unittest.main()
