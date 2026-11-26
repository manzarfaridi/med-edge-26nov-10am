# Phase 3: partner brands, contact inquiries, KYC-verified client reviews (+ admin management).
import re
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from auth import get_current_user, require_admin
from catalog import page_meta, parse_object_id
from database import db
from models import BaseDocument, User, now_iso
from ratelimit import rate_limit

router = APIRouter(prefix="/api")
admin = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])


# ---------------- Models ----------------
class BrandFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    name: str = Field(min_length=1, max_length=120)
    logo_url: str = Field(default="", max_length=1000, pattern=r"^($|/|https?://)")
    categories: list[str] = Field(default_factory=list, max_length=20)
    authorization_status: Literal["authorized", "partner"] = "partner"
    description: str = Field(default="", max_length=500)


class Brand(BrandFields, BaseDocument):
    created_at: str = Field(default_factory=now_iso)


class InquiryIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=80)
    organization: str = Field(min_length=2, max_length=120)
    inquiry_type: Literal["hospital", "supplier"]
    phone: str = Field(min_length=10, max_length=16)
    email: str = Field(default="", max_length=200)
    city: str = Field(default="", max_length=60)
    message: str = Field(min_length=5, max_length=2000)


class Inquiry(InquiryIn, BaseDocument):
    status: Literal["new", "resolved"] = "new"
    created_at: str = Field(default_factory=now_iso)


class ReviewIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reviewer_name: str = Field(min_length=2, max_length=80)
    hospital_name: str = Field(min_length=2, max_length=120)
    city: str = Field(min_length=2, max_length=60)
    rating: int = Field(ge=1, le=5)
    review_text: str = Field(min_length=10, max_length=1500)


class Review(ReviewIn, BaseDocument):
    user_id: Optional[str] = None
    approval_status: Literal["pending", "approved", "rejected"] = "pending"
    is_sample: bool = False
    created_at: str = Field(default_factory=now_iso)


class StatusIn(BaseModel):
    status: str = Field(min_length=1, max_length=20)


# ---------------- Public ----------------
@router.get("/brands")
async def list_brands():
    return [Brand.from_mongo(d).model_dump() async for d in db.brands.find().sort("name", 1)]


@router.post("/contact-inquiries", status_code=201, dependencies=[Depends(rate_limit("contact", 5, 600))])
async def create_inquiry(body: InquiryIn):
    if body.email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", body.email):
        raise HTTPException(status_code=400, detail="Please enter a valid email or leave it empty")
    res = await db.contact_inquiries.insert_one(Inquiry(**body.model_dump()).to_mongo())
    return {"id": str(res.inserted_id)}


@router.get("/reviews")
async def list_reviews():
    docs = [Review.from_mongo(d) async for d in db.client_reviews.find({"approval_status": "approved", "is_sample": {"$ne": True}}).sort("created_at", -1)]
    count = len(docs)
    dist = {str(s): sum(1 for r in docs if r.rating == s) for s in range(5, 0, -1)}
    return {
        "average": round(sum(r.rating for r in docs) / count, 1) if count else 0,
        "count": count, "distribution": dist,
        "items": [r.model_dump(exclude={"user_id"}) for r in docs],
    }


@router.post("/reviews", status_code=201, dependencies=[Depends(rate_limit("reviews", 5, 3600))])
async def submit_review(body: ReviewIn, user: User = Depends(get_current_user)):
    if user.kyc_status != "verified":
        raise HTTPException(status_code=403, detail="Only KYC-verified buyers can post a review")
    if await db.client_reviews.find_one({"user_id": user.id, "approval_status": "pending"}):
        raise HTTPException(status_code=409, detail="Your previous review is still awaiting approval")
    res = await db.client_reviews.insert_one(Review(user_id=user.id, **body.model_dump()).to_mongo())
    return {"id": str(res.inserted_id), "approval_status": "pending"}


# ---------------- Admin ----------------
@admin.post("/brands", status_code=201)
async def create_brand(body: BrandFields):
    brand = Brand(**body.model_dump())
    res = await db.brands.insert_one(brand.to_mongo())
    brand.id = str(res.inserted_id)
    return brand.model_dump()


@admin.put("/brands/{brand_id}")
async def update_brand(brand_id: str, body: BrandFields):
    res = await db.brands.update_one({"_id": parse_object_id(brand_id, "Brand")}, {"$set": body.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Brand not found")
    return Brand.from_mongo(await db.brands.find_one({"_id": ObjectId(brand_id)})).model_dump()


@admin.delete("/brands/{brand_id}")
async def delete_brand(brand_id: str):
    res = await db.brands.delete_one({"_id": parse_object_id(brand_id, "Brand")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Brand not found")
    return {"deleted": True}


@admin.get("/inquiries")
async def list_inquiries(page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=100)):
    total = await db.contact_inquiries.count_documents({})
    docs = await db.contact_inquiries.find().sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(page_size)
    return {"items": [Inquiry.from_mongo(d).model_dump() for d in docs], **page_meta(total, page, page_size)}


@admin.post("/inquiries/{inquiry_id}/status")
async def inquiry_status(inquiry_id: str, body: StatusIn):
    if body.status not in ("new", "resolved"):
        raise HTTPException(status_code=422, detail="Status must be new or resolved")
    res = await db.contact_inquiries.update_one({"_id": parse_object_id(inquiry_id, "Inquiry")}, {"$set": {"status": body.status}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Inquiry not found")
    return {"status": body.status}


@admin.get("/reviews")
async def admin_reviews(status: Optional[Literal["pending", "approved", "rejected"]] = None):
    filt = {"approval_status": status} if status else {}
    return [Review.from_mongo(d).model_dump() async for d in db.client_reviews.find(filt).sort("created_at", -1).limit(200)]


@admin.post("/reviews/{review_id}/status")
async def review_status(review_id: str, body: StatusIn):
    if body.status not in ("approved", "rejected", "pending"):
        raise HTTPException(status_code=422, detail="Invalid status")
    res = await db.client_reviews.update_one({"_id": parse_object_id(review_id, "Review")}, {"$set": {"approval_status": body.status}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Review not found")
    return {"approval_status": body.status}


@admin.delete("/reviews/{review_id}")
async def delete_review(review_id: str):
    res = await db.client_reviews.delete_one({"_id": parse_object_id(review_id, "Review")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Review not found")
    return {"deleted": True}


# ---------------- Seed ----------------
async def seed_site() -> None:
    """Brands from existing catalog companies (only when empty). Removes any old demo reviews left by earlier versions."""
    if await db.brands.count_documents({}) == 0:
        pipeline = [{"$group": {"_id": "$company_name", "cats": {"$addToSet": "$main_category"},
                                "auth": {"$max": "$is_company_authenticated"}}}]
        async for g in db.products.aggregate(pipeline):
            if g["_id"]:
                await db.brands.insert_one(Brand(name=g["_id"], categories=sorted(g["cats"]),
                                                 authorization_status="authorized" if g["auth"] else "partner").to_mongo())
    await db.client_reviews.delete_many({"is_sample": True})  # demo reviews must never be shown as real ones
