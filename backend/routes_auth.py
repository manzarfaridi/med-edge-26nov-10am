# Account routes: register (with KYC docs), login, me, KYC re-upload, private file download, self profile/address/delete.
from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from auth import (EMAIL_RE, check_lockout, clear_failures, create_token, get_current_user, hash_password,
                  record_failure, user_out, verify_password)
from database import db
from config import BUYER_PASSWORD_LOGIN, GOOGLE_CLIENT_ID
from google_auth import verify_google_credential
from models import GoogleIn, LoginIn, User
from permissions import STAFF_ROLES
from ratelimit import client_ip, rate_limit
from storage import delete_owner_kyc_files, load_file, read_kyc_upload, save_kyc_file

router = APIRouter(prefix="/api")

KYC_DOCS = {  # form field -> (user field, label)
    "drug_license": ("drug_license_url", "Drug License"),
    "gst_doc": ("gst_doc_url", "GST Certificate"),
    "ima_reg": ("ima_reg_url", "IMA Registration"),
}


async def _create_buyer(full_name: str, firm: str, email: str, phone: str, files: dict, **extra):
    """Shared by Google sign-up: validates every KYC document, creates the account, saves the files."""
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    payloads = {k: (f.filename or "", *await read_kyc_upload(f, KYC_DOCS[k][1])) for k, f in files.items()}
    user = User(full_name=full_name.strip(), clinic_or_firm_name=firm.strip(), email=email, phone=phone.strip(), **extra)
    try:
        res = await db.users.insert_one(user.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    uid = str(res.inserted_id)
    try:
        urls = {KYC_DOCS[k][0]: await save_kyc_file(uid, k, name, data, ext, ctype)
                for k, (name, data, ext, ctype) in payloads.items()}
    except HTTPException:
        await db.users.delete_one({"_id": res.inserted_id})
        await db.files.update_many({"owner_id": uid}, {"$set": {"is_deleted": True}})
        raise
    await db.users.update_one({"_id": res.inserted_id}, {"$set": urls})
    doc = await db.users.find_one({"_id": res.inserted_id})
    return {"token": create_token(uid), "user": user_out(User.from_mongo(doc))}


@router.get("/auth/config")
async def auth_config():
    return {"google_client_id": GOOGLE_CLIENT_ID, "password_login": BUYER_PASSWORD_LOGIN}


@router.post("/auth/google/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def google_register(
    credential: str = Form(..., min_length=20, max_length=4000),
    full_name: str = Form(..., min_length=2, max_length=80),
    clinic_or_firm_name: str = Form(..., min_length=2, max_length=120),
    phone: str = Form(..., min_length=10, max_length=16),
    drug_license: UploadFile | None = File(None),
    gst_doc: UploadFile | None = File(None),
    ima_reg: UploadFile | None = File(None),
):
    ident = await verify_google_credential(credential)
    files = {k: f for k, f in {"drug_license": drug_license, "gst_doc": gst_doc, "ima_reg": ima_reg}.items() if f and f.filename}
    return await _create_buyer(full_name, clinic_or_firm_name, ident["email"], phone, files, google_sub=ident["sub"])


@router.post("/auth/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def register(
    full_name: str = Form(..., min_length=2, max_length=80),
    clinic_or_firm_name: str = Form(..., min_length=2, max_length=120),
    email: str = Form(..., max_length=200),
    phone: str = Form(..., min_length=10, max_length=16),
    password: str = Form(..., min_length=8, max_length=128),
    drug_license: UploadFile | None = File(None),
    gst_doc: UploadFile | None = File(None),
    ima_reg: UploadFile | None = File(None),
):
    if not BUYER_PASSWORD_LOGIN:
        raise HTTPException(status_code=403, detail="Please sign up with your Google account")
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address")
    files = {k: f for k, f in {"drug_license": drug_license, "gst_doc": gst_doc, "ima_reg": ima_reg}.items() if f and f.filename}
    return await _create_buyer(full_name, clinic_or_firm_name, email, phone, files, password_hash=hash_password(password))

@router.post("/auth/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def register(
    full_name: str = Form(..., min_length=2, max_length=80),
    clinic_or_firm_name: str = Form(..., min_length=2, max_length=120),
    email: str = Form(..., max_length=200),
    phone: str = Form(..., min_length=10, max_length=16),
    password: str = Form(..., min_length=8, max_length=128),
    drug_license: UploadFile | None = File(None),
    gst_doc: UploadFile | None = File(None),
    ima_reg: UploadFile | None = File(None),
):
    if not BUYER_PASSWORD_LOGIN:
        raise HTTPException(status_code=403, detail="Please sign up with your Google account")
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address")
    files = {"drug_license": drug_license, "gst_doc": gst_doc, "ima_reg": ima_reg}
    return await _create_buyer(full_name, clinic_or_firm_name, email, phone, files, password_hash=hash_password(password))


def _client_ip(request: Request) -> str:
    return client_ip(request)


@router.post("/auth/login")
async def login(body: LoginIn, request: Request):
    email = body.email.strip().lower()
    ip = _client_ip(request)
    check_lockout(email, ip)
    doc = await db.users.find_one({"email": email})
    if not doc or not verify_password(body.password, doc.get("password_hash", "")):
        record_failure(email, ip)
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    user = User.from_mongo(doc)
    if user.status != "active":
        raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
    if user.role not in STAFF_ROLES and not BUYER_PASSWORD_LOGIN:
        raise HTTPException(status_code=403, detail="Buyers sign in with Google. Please use 'Continue with Google'.")
    clear_failures(email, ip)
    return {"token": create_token(user.id), "user": user_out(user)}


@router.get("/auth/me")
async def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.post("/auth/kyc-documents")
async def reupload_kyc(
    user: User = Depends(get_current_user),
    drug_license: UploadFile | None = File(None),
    gst_doc: UploadFile | None = File(None),
    ima_reg: UploadFile | None = File(None),
):
    if user.kyc_status != "rejected":
        raise HTTPException(status_code=400, detail="Documents can be re-uploaded only after a KYC rejection")
    files = {k: f for k, f in {"drug_license": drug_license, "gst_doc": gst_doc, "ima_reg": ima_reg}.items() if f and f.filename}
    if not files:
        raise HTTPException(status_code=400, detail="Please choose at least one document")
    payloads = {k: (f.filename, *await read_kyc_upload(f, KYC_DOCS[k][1])) for k, f in files.items()}
    updates = {KYC_DOCS[k][0]: await save_kyc_file(user.id, k, name, data, ext, ctype)
               for k, (name, data, ext, ctype) in payloads.items()}
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {**updates, "kyc_status": "pending"}})
    return user_out(User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)})))


@router.get("/files/{file_id}")
async def download_file(file_id: str, user: User = Depends(get_current_user)):
    if not ObjectId.is_valid(file_id):
        raise HTTPException(status_code=404, detail="File not found")
    doc = await db.files.find_one({"_id": ObjectId(file_id), "is_deleted": {"$ne": True}})
    if not doc:
        raise HTTPException(status_code=404, detail="File not found")
    if user.role != "admin" and doc.get("owner_id") != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    data, content_type = await load_file(doc["storage_path"])
    return Response(
        content=data,
        media_type=doc.get("content_type") or content_type,
        headers={"Content-Disposition": f'inline; filename="{doc.get("original_filename", "document")}"'},
    )


# ---------------- Self Profile, Editable Address & Account Deletion ----------------
class AddressUpdateIn(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=80)
    phone: str = Field(..., min_length=10, max_length=16)
    clinic_or_firm_name: str = Field(..., min_length=2, max_length=120)
    address: str = Field(..., min_length=3, max_length=300)
    city: str = Field(default="", max_length=60)
    pin_code: str = Field(default="", max_length=10)


class DeleteAccountIn(BaseModel):
    confirm_delete_data: bool = False


@router.get("/me/profile")
async def get_my_profile(user: User = Depends(get_current_user)):
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    if not doc:
        raise HTTPException(status_code=404, detail="User not found")
    kyc_docs = []
    async for f in db.files.find({"owner_id": user.id, "is_deleted": {"$ne": True}}):
        kyc_docs.append({
            "id": str(f["_id"]),
            "kind": f.get("doc_type", ""),
            "original_name": f.get("original_filename", "Uploaded Document"),
            "created_at": f.get("created_at", ""),
        })
    base = user_out(User.from_mongo(doc))
    base.update({
        "address": doc.get("address", ""),
        "city": doc.get("city", ""),
        "pin_code": doc.get("pin_code", ""),
        "kyc_documents": kyc_docs,
    })
    return base


@router.put("/me/address")
async def update_my_address(body: AddressUpdateIn, user: User = Depends(get_current_user)):
    updates = {
        "full_name": body.full_name.strip(),
        "phone": body.phone.strip(),
        "clinic_or_firm_name": body.clinic_or_firm_name.strip(),
        "address": body.address.strip(),
        "city": body.city.strip(),
        "pin_code": body.pin_code.strip(),
    }
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": updates})
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    out = user_out(User.from_mongo(doc))
    out.update({
        "address": doc.get("address", ""),
        "city": doc.get("city", ""),
        "pin_code": doc.get("pin_code", ""),
    })
    return out


@router.delete("/me/account")
async def delete_my_account(body: DeleteAccountIn, user: User = Depends(get_current_user)):
    if user.role == "admin":
        raise HTTPException(status_code=403, detail="Admin accounts cannot be deleted here")
    if not body.confirm_delete_data:
        raise HTTPException(status_code=400, detail="Please tick the confirmation checkbox to delete your data and profile")
    await delete_owner_kyc_files(user.id)
    await db.notifications.delete_many({"user_id": user.id})
    await db.sample_requisitions.delete_many({"user_id": user.id})
    await db.users.delete_one({"_id": ObjectId(user.id)})
    return {"deleted": True}
SINGLE_KYC_LABELS = {
    "pharmacy_20a_20b": ("drug_license_url", "Pharmacy Drug License (20A & 20B)"),
    "gst": ("gst_doc_url", "GST Certificate"),
    "mci": ("ima_reg_url", "MCI / Medical Council of India Registration"),
    "ot_nursing_ref": ("ima_reg_url", "O.T. / Nursing Student (Only for References)"),
    "medical_student_id": ("ima_reg_url", "Medical Student College ID Card"),
}


@router.post("/me/kyc-single")
async def submit_single_kyc(
    proof_type: str = Form(..., min_length=2, max_length=40),
    institution_name: str = Form(..., min_length=2, max_length=140),
    registration_number: str = Form("", max_length=80),
    terms_accepted: str = Form(...),
    document: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    if terms_accepted.lower() not in ("true", "1", "yes", "on"):
        raise HTTPException(status_code=400, detail="Please accept the Terms & Conditions to proceed")
    if proof_type not in SINGLE_KYC_LABELS:
        raise HTTPException(status_code=400, detail="Invalid KYC proof type selected")
    if not document or not document.filename:
        raise HTTPException(status_code=400, detail="Please upload a valid KYC document (PDF, JPG, or PNG)")

    url_field, label = SINGLE_KYC_LABELS[proof_type]
    data, ext, ctype = await read_kyc_upload(document, label)
    file_url = await save_kyc_file(user.id, proof_type, document.filename, data, ext, ctype)

    updates = {
        url_field: file_url,
        "clinic_or_firm_name": institution_name.strip(),
        "kyc_proof_type": proof_type,
        "kyc_proof_label": label,
        "kyc_registration_number": registration_number.strip(),
        "kyc_status": "pending",
    }
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": updates})
    updated_doc = await db.users.find_one({"_id": ObjectId(user.id)})
    return user_out(User.from_mongo(updated_doc))
