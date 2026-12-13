# CSV bulk-add parsing for companies and representatives. Pure functions (no database).
import csv
import io
from typing import Iterable

MAX_ROWS = 500


def parse_csv(text: str, required: Iterable[str], allowed: Iterable[str], max_rows: int = MAX_ROWS):
    """Returns (rows, errors). rows = [(line_no, {column: value})] keeping only `allowed` columns.

    Raises ValueError when a required column is missing from the header or there are too many rows.
    """
    required, allowed = list(required), list(allowed)
    reader = csv.DictReader(io.StringIO(text))
    headers = [(h or "").strip().lower() for h in (reader.fieldnames or [])]
    missing = [c for c in required if c not in headers]
    if missing:
        raise ValueError("CSV header must include: " + ", ".join(missing))
    rows, errors = [], []
    for line_no, raw in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items() if k}
        if not any(row.values()):
            continue
        if len(rows) + len(errors) >= max_rows:
            raise ValueError(f"A CSV may have at most {max_rows} rows")
        lacking = [c for c in required if not row.get(c)]
        if lacking:
            errors.append({"row": line_no, "error": "Missing " + ", ".join(lacking)})
            continue
        rows.append((line_no, {c: row.get(c, "") for c in allowed if c in row}))
    return rows, errors
