# MongoDB connection + index definitions.
import logging

from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

from config import DB_NAME, MONGO_URL

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

INDEXES: dict[str, list[IndexModel]] = {
    "products": [
        IndexModel([("product_name", ASCENDING)], name="product_name"),
        IndexModel([("company_name", ASCENDING)], name="company_name"),
        IndexModel([("main_category", ASCENDING), ("sub_category", ASCENDING)], name="category"),
        IndexModel([("created_at", DESCENDING)], name="created_at_desc"),
    ],
    "site_settings": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "users": [
        IndexModel([("email", ASCENDING)], name="email", unique=True),
        IndexModel([("kyc_status", ASCENDING), ("created_at", DESCENDING)], name="kyc_status"),
    ],
    "orders_ledger": [
        IndexModel([("order_reference_no", ASCENDING)], name="ref_no", unique=True),
        IndexModel([("user_id", ASCENDING), ("approval_status", ASCENDING), ("approved_at", ASCENDING)], name="user_status"),
        IndexModel([("approval_status", ASCENDING), ("created_at", DESCENDING)], name="status_created"),
        IndexModel([("routing_status", ASCENDING), ("created_at", DESCENDING)], name="routing_created"),
    ],
    "distributors": [
        IndexModel([("name", ASCENDING)], name="name"),
        # one owner per PIN prefix; distributors with no territories are left out of the index
        IndexModel([("territories", ASCENDING)], name="territory_unique", unique=True,
                   partialFilterExpression={"territories.0": {"$exists": True}}),
    ],
    "sample_requisitions": [IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="status_created")],
    "files": [IndexModel([("owner_id", ASCENDING)], name="owner_id")],
    "notifications": [IndexModel([("user_id", ASCENDING), ("dismissed", ASCENDING), ("created_at", DESCENDING)], name="user_open")],
    "client_reviews": [IndexModel([("approval_status", ASCENDING), ("created_at", DESCENDING)], name="status_created")],
    "contact_inquiries": [IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "brands": [IndexModel([("name", ASCENDING)], name="name")],
    "regional_managers": [IndexModel([("scope", ASCENDING), ("company_name", ASCENDING)], name="scope_company"),
                          IndexModel([("product_id", ASCENDING)], name="product_id")],
    "payments": [
        IndexModel([("razorpay_order_id", ASCENDING)], name="rzp_order", unique=True),
        IndexModel([("user_id", ASCENDING)], name="user_id"),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index
                logging.getLogger(__name__).error("ensure_indexes(%s): %s", collection, exc)
