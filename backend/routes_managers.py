# Company Regional Manager box: admin add / edit / hide per brand or per product.
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

from auth import require_admin
from catalog import parse_object_id
from database import db
from managers import brand_key
from models import BaseDocument, now_iso

admin = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])


class ManagerFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    scope: Literal["brand", "product"] = "brand"
    company_name: str = Field(default="", max_length=150)   # brand scope: required. product scope: filled from the product
    product_id: str = Field(default="", max_length=40)      # product scope only
    name: str = Field(min_length=2, max_length=80)
    designation: str = Field(default="Regional Manager", max_length=80)
    region: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=20, pattern=r"^[0-9+ \-]*$")
    whatsapp: str = Field(default="", max_length=20, pattern=r"^[0-9+ \-]*$")
    email: str = Field(default="", max_length=200, pattern=r"^($|[^@\s]+@[^@\s]+\.[^@\s]+)$")
    photo_url: str = Field(default="", max_length=1000, pattern=r"^($|/|https?://)")
    visible: bool = True  # False = keep the entry but do not display the box

    @model_validator(mode="after")
    def _need_target(self):
        if self.scope == "brand" and not self.company_name:
            raise ValueError("Choose the brand for this manager")
        if self.scope == "product" and not self.product_id:
            raise ValueError("Choose the product for this manager")
        return self


class RegionalManager(ManagerFields, BaseDocument):
    product_name: str = ""
    created_at: str = Field(default_factory=now_iso)


async def _prepare(body: ManagerFields) -> dict:
    """Validated document values; fills brand/product names from the catalog."""
    data = body.model_dump()
    data["product_name"] = ""
    if body.scope == "product":
        product = await db.products.find_one({"_id": parse_object_id(body.product_id)})
        if not product:
            raise HTTPException(status_code=400, detail="That product no longer exists")
        data["company_name"], data["product_name"] = product["company_name"], product["product_name"]
    else:
        data["product_id"] = ""
    return data


async def _clash(data: dict, ignore_id: Optional[str] = None) -> bool:
    """One entry per brand and one per product, so the box is never ambiguous."""
    async for d in db.regional_managers.find({"scope": data["scope"]}):
        if ignore_id and str(d["_id"]) == ignore_id:
            continue
        if data["scope"] == "product" and d.get("product_id") == data["product_id"]:
            return True
        if data["scope"] == "brand" and brand_key(d.get("company_name")) == brand_key(data["company_name"]):
            return True
    return False


@admin.get("/managers")
async def list_managers():
    docs = await db.regional_managers.find().sort([("company_name", 1), ("scope", 1)]).to_list(1000)
    return [RegionalManager.from_mongo(d).model_dump() for d in docs]


@admin.post("/managers", status_code=201)
async def create_manager(body: ManagerFields):
    data = await _prepare(body)
    if await _clash(data):
        raise HTTPException(status_code=409, detail="A manager entry already exists for this brand/product. Edit it instead.")
    doc = RegionalManager(**data)
    res = await db.regional_managers.insert_one(doc.to_mongo())
    doc.id = str(res.inserted_id)
    return doc.model_dump()


@admin.put("/managers/{manager_id}")
async def update_manager(manager_id: str, body: ManagerFields):
    oid = parse_object_id(manager_id, "Manager")
    data = await _prepare(body)
    if await _clash(data, ignore_id=manager_id):
        raise HTTPException(status_code=409, detail="A manager entry already exists for this brand/product.")
    res = await db.regional_managers.update_one({"_id": oid}, {"$set": data})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Manager not found")
    return RegionalManager.from_mongo(await db.regional_managers.find_one({"_id": ObjectId(manager_id)})).model_dump()


@admin.post("/managers/{manager_id}/visible")
async def set_visible(manager_id: str, body: dict):
    """Quick Hide / Show toggle from the list."""
    res = await db.regional_managers.update_one({"_id": parse_object_id(manager_id, "Manager")},
                                                {"$set": {"visible": bool(body.get("visible"))}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Manager not found")
    return {"visible": bool(body.get("visible"))}


@admin.delete("/managers/{manager_id}")
async def delete_manager(manager_id: str):
    res = await db.regional_managers.delete_one({"_id": parse_object_id(manager_id, "Manager")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Manager not found")
    return {"deleted": True}
