# Who is allowed into the company and rep panels (used by the panel routes built in the next drops).
# Like require_distributor: the account AND the company / rep behind it must still be active on every request.
from fastapi import Depends, HTTPException

from auth import get_current_user
from catalog import parse_object_id
from database import db
from models import Company, Rep, User
from permissions import feature_enabled


async def require_company(user: User = Depends(get_current_user)) -> Company:
    if user.role != "company" or not user.company_id:
        raise HTTPException(status_code=403, detail="Company access only")
    doc = await db.companies.find_one({"_id": parse_object_id(user.company_id, "Company")})
    if not doc:
        raise HTTPException(status_code=403, detail="This company account no longer exists")
    company = Company.from_mongo(doc)
    if company.status != "active":
        raise HTTPException(status_code=403, detail="This company account is suspended. Please contact Med-Edge.")
    return company


async def require_rep(user: User = Depends(get_current_user)) -> Rep:
    if user.role != "rep" or not user.rep_id or not user.company_id:
        raise HTTPException(status_code=403, detail="Representative access only")
    rep_doc = await db.reps.find_one({"_id": parse_object_id(user.rep_id, "Representative"), "company_id": user.company_id})
    company_doc = await db.companies.find_one({"_id": parse_object_id(user.company_id, "Company")}, {"status": 1})
    if not rep_doc or not company_doc:
        raise HTTPException(status_code=403, detail="This representative account no longer exists")
    rep = Rep.from_mongo(rep_doc)
    if rep.status != "active" or company_doc.get("status") != "active":
        raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
    return rep


def company_feature(name: str):
    """Dependency: the company, only if the admin has not switched this feature off for it."""
    async def dep(company: Company = Depends(require_company)) -> Company:
        if not feature_enabled("company", company.features, name):
            raise HTTPException(status_code=403, detail="This feature is turned off for your account. Please contact Med-Edge.")
        return company
    return dep


def rep_feature(name: str):
    async def dep(rep: Rep = Depends(require_rep)) -> Rep:
        if not feature_enabled("rep", rep.features, name):
            raise HTTPException(status_code=403, detail="This feature is turned off for your account. Please contact Med-Edge.")
        return rep
    return dep
