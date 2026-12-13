# Audit trail: who did what, when. Written for every account change (and later for "view as" sessions).
# Logging never blocks the action it describes.
import logging
from datetime import datetime, timezone
from typing import Any, Optional

logger = logging.getLogger(__name__)


def audit_event(*, actor_id: str, actor_name: str, actor_role: str, action: str, target_type: str,
                target_id: str = "", company_id: str = "", detail: str = "", at: Optional[str] = None) -> dict:
    """One audit row. `detail` is plain text and must never contain passwords or tokens."""
    return {
        "actor_id": actor_id, "actor_name": (actor_name or "")[:120], "actor_role": actor_role,
        "action": action, "target_type": target_type, "target_id": target_id, "company_id": company_id,
        "detail": (detail or "")[:500], "created_at": at or datetime.now(timezone.utc).isoformat(),
    }


def actor_fields(user: Any) -> dict:
    return {"actor_id": str(getattr(user, "id", "") or ""),
            "actor_name": getattr(user, "full_name", "") or getattr(user, "email", ""),
            "actor_role": getattr(user, "role", "")}


async def log_audit(user: Any, action: str, target_type: str, target_id: str = "", company_id: str = "", detail: str = "") -> None:
    try:
        from database import db  # imported here so this module can be tested without a database
        await db.audit_log.insert_one(audit_event(**actor_fields(user), action=action, target_type=target_type,
                                                  target_id=str(target_id), company_id=company_id, detail=detail))
    except Exception as exc:  # the audit trail must never break the real action
        logger.error("audit log failed (%s): %s", action, exc)


async def record_view_as_page(claims: dict, path: str) -> None:
    """One audit row per distinct panel page an admin opens during a view-as session."""
    try:
        from database import db
        await db.audit_log.insert_one(audit_event(actor_id=str(claims.get("vas", "")), actor_name="Med-Edge admin (view as)",
                                                  actor_role="admin", action="view_as.page", target_type="page",
                                                  company_id=str(claims.get("cid", "")), detail=path[:300]))
    except Exception as exc:
        logger.error("view-as audit failed: %s", exc)
