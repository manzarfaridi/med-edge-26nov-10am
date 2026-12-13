# Roles and per-account feature switches. Pure functions (no database), so they are easy to test.
#
# STAFF_ROLES log in with email + password and are never buyers: they are left out of the buyer KYC list
# and can use the password login. PANEL_ROLES each have their own panel (/distributor, /company, /rep).
from typing import Any, Optional

STAFF_ROLES = ("admin", "distributor", "company", "rep")
PANEL_ROLES = ("distributor", "company", "rep")

# What each switch means is documented here; the admin can turn any of them off per account.
FEATURES: dict[str, dict[str, bool]] = {
    "company": {
        "manage_products": True,   # add / edit own products
        "upload_media": True,      # upload images, brochures, IFU files
        "manage_reps": True,       # add / edit / remove own representatives
        "view_dashboard": True,    # enquiry and response-time dashboard
        "auto_publish": False,     # products go live without admin review (off = every product is reviewed first)
    },
    "rep": {
        "view_leads": True,        # see the enquiries sent to this representative
    },
}


def is_staff(role: Optional[str]) -> bool:
    return role in STAFF_ROLES


def default_features(role: str) -> dict[str, bool]:
    return dict(FEATURES.get(role, {}))


def clean_features(role: str, incoming: Optional[dict[str, Any]]) -> dict[str, bool]:
    """Full switch set for a role: defaults overridden by what the admin sent. Unknown names are rejected."""
    known = FEATURES.get(role)
    if known is None:
        raise ValueError(f"The role '{role}' has no feature switches")
    merged = dict(known)
    for name, value in (incoming or {}).items():
        if name not in known:
            raise ValueError(f"Unknown feature '{name}'. Allowed: {', '.join(known)}")
        if not isinstance(value, bool):
            raise ValueError(f"Feature '{name}' must be true or false")
        merged[name] = value
    return merged


def effective_features(role: str, stored: Optional[dict[str, Any]]) -> dict[str, bool]:
    """Every switch with its current value: what the admin set, else the default."""
    return {name: feature_enabled(role, stored, name) for name in FEATURES.get(role, {})}


def feature_enabled(role: str, stored: Optional[dict[str, Any]], name: str) -> bool:
    """A switch the admin never touched uses its default. A name that does not exist is always off."""
    known = FEATURES.get(role, {})
    if name not in known:
        return False
    value = (stored or {}).get(name, known[name])
    return value if isinstance(value, bool) else known[name]
