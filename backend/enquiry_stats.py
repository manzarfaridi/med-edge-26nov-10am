# Response statistics for enquiries (rep leads and "Request via distributor" orders). Pure functions (no database).
from datetime import datetime
from typing import Iterable, Optional

STATUSES = ("new", "contacted", "quoted", "won", "lost")


def _parse(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def response_hours(lead: dict) -> Optional[float]:
    """Hours from reaching the rep or distributor to their first move off 'new'. None if they have not responded."""
    start = _parse(lead.get("routed_at")) or _parse(lead.get("created_at"))
    end = _parse(lead.get("first_response_at"))
    if not start or not end:
        return None
    return round(max(0.0, (end - start).total_seconds() / 3600), 2)


def summarize(leads: Iterable[dict], deadline_hours: int, now_iso: str) -> dict:
    """Counts by status, how many have been answered, the average response time and how many are overdue."""
    now = _parse(now_iso)
    by_status = {s: 0 for s in STATUSES}
    hours, overdue, total = [], 0, 0
    for lead in leads:
        total += 1
        status = lead.get("lead_status") if lead.get("lead_status") in by_status else "new"  # old rows have no status: new
        by_status[status] += 1
        h = response_hours(lead)
        if h is not None:
            hours.append(h)
        elif status == "new" and now:
            start = _parse(lead.get("routed_at")) or _parse(lead.get("created_at"))
            if start and (now - start).total_seconds() >= deadline_hours * 3600:
                overdue += 1
    return {"total": total, "by_status": by_status, "responded": len(hours),
            "avg_response_hours": round(sum(hours) / len(hours), 1) if hours else None, "overdue": overdue}
