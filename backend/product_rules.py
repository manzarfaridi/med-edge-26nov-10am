# Small product rules that do not need the database. Pure functions, so they are easy to test.
from typing import Any

AVAILABILITY_VALUES = ("available", "on_order", "not_available")
_ALIASES = {
    "available": "available", "in_stock": "available", "instock": "available", "yes": "available",
    "available_on_order": "on_order", "on_order": "on_order", "order": "on_order", "to_order": "on_order",
    "not_available": "not_available", "unavailable": "not_available", "out_of_stock": "not_available", "no": "not_available",
}


def normalize_availability(value: Any) -> Any:
    """Accepts the stored values and friendly text ("Available on order", "Not available", "out of stock") from CSV uploads.

    An empty value means "available". Anything not understood is returned unchanged so the model can refuse it.
    """
    if value is None or (isinstance(value, str) and not value.strip()):
        return "available"
    key = str(value).strip().lower().replace("-", "_").replace(" ", "_")
    return _ALIASES.get(key, value)
