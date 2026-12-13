# Company names, slugs and the one-time migration plan. Pure functions (no database).
import re
from collections import Counter
from typing import Iterable

from managers import brand_key  # lower-case, single-spaced name used to match brands everywhere


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
    return slug or "company"


def unique_slug(base: str, taken: Iterable[str]) -> str:
    taken = set(taken)
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"


def group_company_names(names: Iterable[str]) -> list[dict]:
    """Merge spelling variants ('Ethicon', 'ethicon ', 'ETHICON') into one company each.

    The display name is the most common spelling (ties: the one seen first). Blank names are skipped.
    """
    spellings: dict[str, Counter] = {}
    order: dict[str, int] = {}
    for raw in names:
        name = " ".join((raw or "").split())
        key = brand_key(name)
        if not key:
            continue
        spellings.setdefault(key, Counter())[name] += 1
        order.setdefault(key, len(order))
    out = []
    for key, counter in spellings.items():
        best = max(counter.items(), key=lambda kv: (kv[1], -min(order[key], 10**6)))
        out.append({"key": key, "name": best[0], "variants": sorted(counter), "count": sum(counter.values())})
    return sorted(out, key=lambda g: g["key"])


def plan_migration(product_company_names: Iterable[str], existing: dict[str, str]) -> dict:
    """What the migration would do. `existing` maps name_key -> slug of companies that already exist.

    Returns {"create": [{name, name_key, slug, variants, count}], "already": [name_key, ...]}.
    """
    taken = set(existing.values())
    create, already = [], []
    for group in group_company_names(product_company_names):
        if group["key"] in existing:
            already.append(group["key"])
            continue
        slug = unique_slug(slugify(group["name"]), taken)
        taken.add(slug)
        create.append({"name": group["name"], "name_key": group["key"], "slug": slug,
                       "variants": group["variants"], "count": group["count"]})
    return {"create": create, "already": already}
