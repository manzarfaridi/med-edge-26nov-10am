# PIN-code territory routing. Pure functions (no database), so they are easy to test.
#
# A distributor owns a list of PIN prefixes (2-6 digits), e.g. "823" = every PIN starting 823.
# For a delivery PIN the LONGEST matching prefix wins, so a full 6-digit PIN can carve one
# area out of a wider prefix. The same prefix can never belong to two distributors.
import re
from typing import Iterable, Optional

PIN_RE = re.compile(r"^[1-9][0-9]{5}$")
PREFIX_RE = re.compile(r"^[1-9][0-9]{1,5}$")


def clean_pin(value) -> str:
    """Keep digits only: '823 001' -> '823001'."""
    return re.sub(r"\D", "", str(value or ""))


def is_valid_pin(value) -> bool:
    return bool(PIN_RE.match(str(value or "")))


def parse_prefixes(raw) -> list[str]:
    """Accepts a list or a comma / space / newline separated string. Returns unique prefixes in order.

    Raises ValueError naming every entry that is not a 2-6 digit prefix not starting with 0.
    """
    if raw is None:
        return []
    items = re.split(r"[,\s;]+", raw) if isinstance(raw, str) else [str(x) for x in raw]
    seen: list[str] = []
    bad: list[str] = []
    for item in items:
        item = item.strip()
        if not item:
            continue
        if not PREFIX_RE.match(item):
            bad.append(item)
        elif item not in seen:
            seen.append(item)
    if bad:
        raise ValueError("Territories must be 2-6 digit PIN prefixes not starting with 0. Invalid: " + ", ".join(bad))
    return seen


def normalize_whatsapp(raw) -> str:
    """Digits with country code, ready for wa.me. A 10-digit number is treated as Indian (+91)."""
    digits = re.sub(r"\D", "", str(raw or "")).lstrip("0")
    if len(digits) == 10:
        if digits[0] not in "6789":
            raise ValueError("Enter a valid 10-digit Indian mobile number, or the number with country code")
        return "91" + digits
    if 11 <= len(digits) <= 15:
        return digits
    raise ValueError("Enter a valid WhatsApp number (10 digits, or with country code)")


def match_distributor(pin: str, rules: Iterable[tuple[str, str]]) -> Optional[str]:
    """rules = (prefix, distributor_id) pairs. Returns the owner of the longest matching prefix, or None."""
    best: Optional[str] = None
    best_len = 0
    for prefix, owner in rules:
        if pin.startswith(prefix) and len(prefix) > best_len:
            best, best_len = owner, len(prefix)
    return best


def find_conflicts(prefixes: Iterable[str], rules: Iterable[tuple[str, str]], own_id: Optional[str] = None) -> dict[str, str]:
    """Prefixes that another distributor already owns (exact same prefix). Returns {prefix: owner_id}."""
    owned = {prefix: owner for prefix, owner in rules if owner != own_id}
    return {p: owned[p] for p in prefixes if p in owned}
