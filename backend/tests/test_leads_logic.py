# Unit tests for lead tracking: models, roles and what a distributor is allowed to see.
# Pure logic: packages that are not installed (fastapi, pymongo, ...) are replaced by stand-ins,
# so this runs without a server or database:  python -m pytest -c /dev/null backend/tests/test_leads_logic.py
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

try:
    from bson import ObjectId  # noqa: F401
except ImportError:
    bson = types.ModuleType("bson")

    class ObjectId(str):
        @staticmethod
        def is_valid(v):
            return isinstance(v, str) and len(v) == 24

    bson.ObjectId = ObjectId
    sys.modules["bson"] = bson
for name in ["fastapi", "pymongo", "pymongo.errors", "dotenv"]:  # third-party: stand in only if missing
    try:
        __import__(name)
    except ImportError:
        sys.modules[name] = MagicMock()
for name in ["auth", "catalog", "database"]:  # project modules that need a live database / .env: always replaced
    sys.modules[name] = MagicMock()

import importlib

import pytest
from pydantic import ValidationError

from models import DistributorLoginIn, LeadStatusIn, Order, User, history_event


def _order(**extra):
    base = {"_id": "b" * 24, "order_reference_no": "MED-1001", "buyer_name": "Dr A", "clinic_or_firm_name": "City Hospital",
            "city": "Gaya", "phone": "9876543210", "delivery_pin_code": "823001", "routing_status": "routed",
            "distributor_id": "d" * 24,
            "items_json": [{"product_id": "p", "product_name": "Silk 2-0", "company_name": "Ethicon",
                            "sub_category": "Non-absorbable", "quantity": 12, "unit_price": 99.5, "subtotal": 1194.0}],
            "total_quantity": 12, "total_amount": 1194.0, "admin_note": "internal", "user_id": "u" * 24,
            "lead_history": [history_event("Buyer", "created", "x")]}
    base.update(extra)
    return Order.model_validate(base)


def test_old_orders_without_lead_fields_still_load():
    legacy = Order.model_validate({"_id": "a" * 24, "order_reference_no": "MED-1", "buyer_name": "A", "clinic_or_firm_name": "B",
                                   "city": "C", "phone": "9876543210", "items_json": [], "total_quantity": 0, "total_amount": 0})
    assert legacy.lead_status == "new" and legacy.lead_history == [] and legacy.first_response_at is None


def test_distributor_cannot_set_new_or_invent_statuses():
    assert LeadStatusIn(status="quoted", note="  rate 100  ").note == "rate 100"
    for bad in ["new", "approved", ""]:
        with pytest.raises(ValidationError):
            LeadStatusIn(status=bad)
    with pytest.raises(ValidationError):
        LeadStatusIn(status="won", note="x" * 301)


def test_login_password_rules():
    assert DistributorLoginIn(email="d@x.in").password is None
    with pytest.raises(ValidationError):
        DistributorLoginIn(email="d@x.in", password="short")


def test_distributor_role_and_unknown_role():
    u = User(full_name="D", email="d@x.in", password_hash="h", role="distributor", distributor_id="d" * 24)
    assert u.role == "distributor" and u.distributor_id
    with pytest.raises(ValidationError):
        User(full_name="D", email="d@x.in", password_hash="h", role="superuser")


def test_history_event_shape():
    assert set(history_event("Admin", "assigned", "x")) == {"at", "by", "event", "detail"}


def test_lead_out_hides_prices_and_admin_notes():
    panel = importlib.import_module("routes_distributor_panel")
    out = panel.lead_out(_order(), True)
    flat = repr(out)
    assert "99.5" not in flat and "1194" not in flat and "internal" not in flat and "unit_price" not in flat
    assert "total_amount" not in out
    assert out["items"] == [{"product_name": "Silk 2-0", "company_name": "Ethicon", "sub_category": "Non-absorbable", "quantity": 12}]
    assert out["buyer_kyc_verified"] is True and out["lead_status"] == "new" and out["phone"] == "9876543210"
