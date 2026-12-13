# One-time (and safe to repeat) migration: give every company name used on products a real company account,
# and link each product to it with `company_id`.
#
#   cd backend
#   python migrate_companies.py            # DRY RUN: only prints what it would do
#   python migrate_companies.py --apply    # does it
#
# Spelling variants ("Ethicon", "ethicon ", "ETHICON") become ONE company. Existing companies are kept.
# Running it again changes nothing that is already done. Take a mongodump backup before --apply.
import argparse
import asyncio

from company_logic import plan_migration
from database import client, db, ensure_indexes
from models import Company
from managers import brand_key
from permissions import default_features

UNLINKED = {"$or": [{"company_id": ""}, {"company_id": None}, {"company_id": {"$exists": False}}]}


async def main(apply: bool) -> None:
    await ensure_indexes()
    names = [g["_id"] async for g in db.products.aggregate([{"$group": {"_id": "$company_name"}}])]
    existing = {d["name_key"]: d["slug"] async for d in db.companies.find({}, {"name_key": 1, "slug": 1}) if d.get("name_key")}
    plan = plan_migration(names, existing)

    print(f"Company names found on products: {len([n for n in names if brand_key(n)])}")
    print(f"Already have a company: {len(plan['already'])}")
    print(f"Companies to create: {len(plan['create'])}")
    for c in plan["create"]:
        extra = f"  (merges: {', '.join(c['variants'])})" if len(c["variants"]) > 1 else ""
        print(f"  + {c['name']}  slug={c['slug']}  products={c['count']}{extra}")

    if not apply:
        print("\nDRY RUN. Nothing was changed. Run with --apply to do it.")
        return

    for c in plan["create"]:
        doc = Company(name=c["name"], slug=c["slug"], name_key=c["name_key"], features=default_features("company"))
        await db.companies.insert_one(doc.to_mongo())

    linked = 0
    async for comp in db.companies.find({}, {"name_key": 1}):
        for name in names:
            if brand_key(name) == comp.get("name_key"):
                res = await db.products.update_many({"company_name": name, **UNLINKED}, {"$set": {"company_id": str(comp["_id"])}})
                linked += res.modified_count
    print(f"\nDone. Companies created: {len(plan['create'])}. Products linked: {linked}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="make the changes (default is a dry run)")
    args = parser.parse_args()
    try:
        asyncio.run(main(args.apply))
    finally:
        client.close()
