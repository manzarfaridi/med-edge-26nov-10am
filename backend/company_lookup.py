# Finds the company a product belongs to, from the company name typed on the product.
from database import db
from managers import brand_key


async def resolve_company_id(company_name: str) -> str:
    """The id of the company with this name (spelling and capitals ignored), or "" if there is none yet."""
    key = brand_key(company_name)
    if not key:
        return ""
    doc = await db.companies.find_one({"name_key": key}, {"_id": 1})
    return str(doc["_id"]) if doc else ""
