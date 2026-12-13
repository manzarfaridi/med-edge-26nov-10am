# Admin "View as": a short, READ-ONLY session inside a company's or distributor's panel, for support and demos.
# The token is a normal login token for the account being viewed, plus a `vas` claim naming the admin.
# A server-wide guard (see server.py) refuses every request that could change data while that claim is present.
from datetime import datetime, timedelta
from typing import Any

VIEW_AS_TTL_MINUTES = 30
SAFE_METHODS = ("GET", "HEAD", "OPTIONS")
LOGGED_PREFIXES = ("/api/company/", "/api/distributor/", "/api/rep/")   # panel data pages: each distinct one is logged once per session


def view_as_claims(user_id: str, admin_id: str, company_id: str, jti: str, now: datetime,
                   ttl_minutes: int = VIEW_AS_TTL_MINUTES) -> dict[str, Any]:
    return {"sub": user_id, "type": "access", "vas": admin_id, "cid": company_id, "jti": jti,
            "exp": now + timedelta(minutes=ttl_minutes)}


def view_as_decision(method: str, path: str, claims: dict) -> str:
    """'pass' = not a view-as token, handle normally; 'block' = refuse; 'allow' / 'allow_log' = read-only request."""
    if not claims.get("vas"):
        return "pass"
    if method.upper() not in SAFE_METHODS:
        return "block"
    return "allow_log" if path.startswith(LOGGED_PREFIXES) else "allow"
