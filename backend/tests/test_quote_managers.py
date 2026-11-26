# Unit tests for the Pro quote (Grand Sum & Tax) and the regional-manager box rules (pure logic).
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from managers import manager_public, pick_manager  # noqa: E402
from quote import build_quote  # noqa: E402


def prod(pid, supply, tax, name="Silk"):
    return {"id": pid, "product_name": name, "company_name": "Ethicon", "sub_category": "Silk", "supply_price": supply, "tax_percentage": tax}


def test_quote_totals_and_gst_breakdown():
    q = build_quote([(prod("a", 100, 12), 10), (prod("b", 50.5, 12), 3), (prod("c", 200, 5), 2)])
    assert q["subtotal"] == 1000 + 151.5 + 400
    assert q["total_qty"] == 15
    by = {g["rate"]: g for g in q["gst_breakdown"]}
    assert by[12]["taxable"] == 1151.5 and by[12]["gst"] == 138.18 and by[5]["gst"] == 20.0
    assert by[12]["cgst"] + by[12]["sgst"] == by[12]["gst"]
    assert q["total_gst"] == 158.18 and q["grand_total"] == 1551.5 + 158.18


def test_quote_lines_add_up_exactly_to_grand_total():
    q = build_quote([(prod(str(i), 33.33 + i, 12), 7 + i) for i in range(9)])
    assert round(sum(l["line_total"] for l in q["lines"]), 2) == q["grand_total"]
    assert round(sum(l["gst_amount"] for l in q["lines"]), 2) == q["total_gst"]


def test_quote_zero_tax_and_empty():
    q = build_quote([(prod("a", 10, 0), 5)])
    assert q["total_gst"] == 0 and q["grand_total"] == 50
    assert build_quote([])["grand_total"] == 0


def e(scope, visible=True, **kw):
    return {"scope": scope, "visible": visible, "name": "R", **kw}


def test_product_entry_beats_brand_and_hidden_product_hides_box():
    brand = e("brand", company_name="Ethicon", name="Brand Mgr")
    prod_entry = e("product", product_id="p1", company_name="Ethicon", name="Product Mgr")
    assert pick_manager([brand, prod_entry], "p1", "Ethicon")["name"] == "Product Mgr"
    assert pick_manager([brand, prod_entry], "p2", "ethicon ")["name"] == "Brand Mgr"      # case/space-insensitive brand match
    hidden = e("product", visible=False, product_id="p1", company_name="Ethicon")
    assert pick_manager([brand, hidden], "p1", "Ethicon") is None                          # hidden for this product only
    assert pick_manager([brand, hidden], "p2", "Ethicon")["name"] == "Brand Mgr"


def test_hidden_or_missing_brand_entry_shows_nothing_and_public_fields_only():
    assert pick_manager([e("brand", visible=False, company_name="Ethicon")], "p1", "Ethicon") is None
    assert pick_manager([], "p1", "Ethicon") is None
    pub = manager_public({"name": "A", "phone": "99", "_id": "x", "visible": True, "scope": "brand"})
    assert pub["name"] == "A" and "_id" not in pub and "visible" not in pub and pub["email"] == ""
    assert manager_public(None) is None
