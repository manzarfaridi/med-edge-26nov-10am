# Regional manager box shown on the Pro product page (pure logic, no database).
#
# An entry belongs to a whole BRAND (company) or to ONE PRODUCT. Rules:
#   1. A product-level entry wins over the brand entry. If it is hidden, the box is hidden for that
#      product even when the brand has a visible manager ("Hide / Not display" per product).
#   2. Otherwise the brand-level entry is used, if it is visible.
#   3. No entry (or hidden) = no box at all.
from typing import Iterable, Optional

PUBLIC_FIELDS = ("name", "designation", "region", "phone", "whatsapp", "email", "photo_url", "company_name")


def brand_key(name: str) -> str:
    return " ".join((name or "").lower().split())


def pick_manager(entries: Iterable[dict], product_id: str, company_name: str) -> Optional[dict]:
    """The manager entry to show for this product, or None."""
    entries = list(entries)
    for e in entries:
        if e.get("scope") == "product" and e.get("product_id") == product_id:
            return e if e.get("visible", True) else None
    for e in entries:
        if e.get("scope") == "brand" and brand_key(e.get("company_name")) == brand_key(company_name):
            return e if e.get("visible", True) else None
    return None


def manager_public(entry: Optional[dict]) -> Optional[dict]:
    """Only the fields a buyer may see (no ids, no internal flags)."""
    if not entry:
        return None
    return {k: entry.get(k, "") for k in PUBLIC_FIELDS}
