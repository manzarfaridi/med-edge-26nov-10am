# Grand Sum & Tax Breakdown for Pro members (pure logic, no database).
#
# Price used = hospital SUPPLY price (what Pro members see), GST added on top.
# Each line is rounded to paise first, so the lines always add up exactly to the totals shown.
from collections import OrderedDict
from typing import Iterable


def r2(x: float) -> float:
    return round(x + 1e-9, 2)


def build_quote(lines: Iterable[tuple[dict, int]]) -> dict:
    """lines: (product dict with product_name, company_name, sub_category, supply_price, tax_percentage, id; quantity)."""
    out_lines, by_rate = [], OrderedDict()
    subtotal = total_gst = 0.0
    total_qty = 0
    for p, qty in lines:
        rate = float(p.get("tax_percentage", 0))
        unit = float(p.get("supply_price", 0))
        taxable = r2(unit * qty)
        gst = r2(taxable * rate / 100)
        out_lines.append({"product_id": str(p.get("id", "")), "product_name": p.get("product_name", ""),
                          "company_name": p.get("company_name", ""), "sub_category": p.get("sub_category", ""),
                          "quantity": qty, "unit_price": r2(unit), "gst_rate": rate, "taxable": taxable,
                          "gst_amount": gst, "line_total": r2(taxable + gst)})
        g = by_rate.setdefault(rate, {"rate": rate, "taxable": 0.0, "gst": 0.0})
        g["taxable"], g["gst"] = r2(g["taxable"] + taxable), r2(g["gst"] + gst)
        subtotal, total_gst, total_qty = r2(subtotal + taxable), r2(total_gst + gst), total_qty + qty
    breakdown = []
    for g in sorted(by_rate.values(), key=lambda x: x["rate"]):
        half = r2(g["gst"] / 2)  # intra-state supply: half CGST, half SGST (IGST for other states = the full amount)
        breakdown.append({**g, "cgst": half, "sgst": r2(g["gst"] - half)})
    return {"lines": out_lines, "total_qty": total_qty, "subtotal": subtotal, "gst_breakdown": breakdown,
            "total_gst": total_gst, "grand_total": r2(subtotal + total_gst)}
