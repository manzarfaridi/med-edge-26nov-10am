# Company isolation. Every query made on behalf of a company or a rep goes through CompanyScope,
# which forces `company_id` onto the filter and onto new documents, so one company can never read or
# change another company's data, even if the request tries to ask for it.
#
# The pure helpers at the top have no database and are unit-tested; CompanyScope only adds `await`.
from typing import Any, Optional


class ScopeError(ValueError):
    """Raised instead of ever running an unscoped query."""


def require_company_id(company_id: Any) -> str:
    if not isinstance(company_id, str) or not company_id.strip():
        raise ScopeError("A company is required for this query")
    return company_id.strip()


def scoped_filter(company_id: Any, filt: Optional[dict] = None) -> dict:
    """The caller's filter AND company_id. The forced value always wins over any company_id in `filt`."""
    cid = require_company_id(company_id)
    return {**(filt or {}), "company_id": cid}


def scoped_doc(company_id: Any, doc: dict) -> dict:
    cid = require_company_id(company_id)
    return {**doc, "company_id": cid}


def guard_update(update: dict) -> dict:
    """Only operator updates are allowed (no whole-document replacement), and none may touch company_id."""
    if not isinstance(update, dict) or not update:
        raise ScopeError("Update must be a non-empty operator document")
    for op, body in update.items():
        if not str(op).startswith("$"):
            raise ScopeError("Whole-document replacement is not allowed on a scoped collection")
        if isinstance(body, dict) and "company_id" in body:
            raise ScopeError("company_id cannot be changed")
    return update


class CompanyScope:
    """Wraps one Motor collection for one company."""

    def __init__(self, collection: Any, company_id: Any):
        self.col = collection
        self.company_id = require_company_id(company_id)

    def filt(self, extra: Optional[dict] = None) -> dict:
        return scoped_filter(self.company_id, extra)

    async def find_one(self, filt: Optional[dict] = None, *args, **kwargs):
        return await self.col.find_one(self.filt(filt), *args, **kwargs)

    def find(self, filt: Optional[dict] = None, *args, **kwargs):
        return self.col.find(self.filt(filt), *args, **kwargs)

    async def count(self, filt: Optional[dict] = None) -> int:
        return await self.col.count_documents(self.filt(filt))

    async def insert_one(self, doc: dict):
        return await self.col.insert_one(scoped_doc(self.company_id, doc))

    async def update_one(self, filt: dict, update: dict):
        return await self.col.update_one(self.filt(filt), guard_update(update))

    async def update_many(self, filt: dict, update: dict):
        return await self.col.update_many(self.filt(filt), guard_update(update))

    async def delete_one(self, filt: dict):
        return await self.col.delete_one(self.filt(filt))
