# Account routes: register (with KYC docs), login, me, KYC re-upload, private file download.
from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pymongo.errors import DuplicateKeyError

from auth import (EMAIL_RE, check_lockout, clear_failures, create_token, get_current_user, hash_password,
                  record_failure, user_out, verify_password)
from database import db
from config import BUYER_PASSWORD_LOGIN, GOOGLE_CLIENT_ID
from google_auth import verify_google_credential
from models import GoogleIn, LoginIn, User
from permissions import STAFF_ROLES
from ratelimit import client_ip, rate_limit
from storage import load_file, read_kyc_upload, save_kyc_file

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
    user = User(full_name=full_name.strip(), clinic_or_firm_name=firm.strip(), email=email, phone=phone.strip(), **extra)  # role/kyc forced to defaults
    try:
        res = await db.users.insert_one(user.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    uid = str(res.inserted_id)
    try:
        urls = {KYC_DOCS[k][0]: await save_kyc_file(uid, k, name, data, ext, ctype)
                for k, (name, data, ext, ctype) in payloads.items()}
    except HTTPException:
        await db.users.delete_one({"_id": res.inserted_id})  # roll back this registration only
        await db.files.update_many({"owner_id": uid}, {"$set": {"is_deleted": True}})
        raise
    await db.users.update_one({"_id": res.inserted_id}, {"$set": urls})
    doc = await db.users.find_one({"_id": res.inserted_id})
    return {"token": create_token(uid), "user": user_out(User.from_mongo(doc))}


@router.get("/auth/config")
async def auth_config():
    """Public: the Google client id the browser needs to show the Google button (empty = not set up).
    `password_login` is true only on a trial/staging server started with BUYER_PASSWORD_LOGIN=1: the sign-in window
    then also offers a test email + password login (Google sign-in cannot work on a phone opening a local IP address)."""
    return {"google_client_id": GOOGLE_CLIENT_ID, "password_login": BUYER_PASSWORD_LOGIN}


@router.post("/auth/google", dependencies=[Depends(rate_limit("google-login", 30, 600))])
async def google_login(body: GoogleIn):
    """Existing account (any role) -> logged in. New email -> {needs_registration} so the site can ask for firm, phone and KYC."""
    ident = await verify_google_credential(body.credential)
    doc = await db.users.find_one({"email": ident["email"]})
    if not doc:
        return {"needs_registration": True, "email": ident["email"], "name": ident["name"]}
    if ident["sub"] and doc.get("google_sub") != ident["sub"]:
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"google_sub": ident["sub"]}})
    user = User.from_mongo(doc)
    if user.status != "active":
        raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
    return {"token": create_token(user.id), "user": user_out(user)}


@router.post("/auth/google/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def google_register(
    credential: str = Form(..., min_length=20, max_length=4000),
    full_name: str = Form(..., min_length=2, max_length=80),
    clinic_or_firm_name: str = Form(..., min_length=2, max_length=120),
    phone: str = Form(..., min_length=10, max_length=16),
    drug_license: UploadFile = File(...),
    gst_doc: UploadFile = File(...),
    ima_reg: UploadFile = File(...),
):
    """New buyer: the email comes from the verified Google token (never from the form)."""
    ident = await verify_google_credential(credential)
    files = {"drug_license": drug_license, "gst_doc": gst_doc, "ima_reg": ima_reg}
    return await _create_buyer(full_name, clinic_or_firm_name, ident["email"], phone, files, google_sub=ident["sub"])


@router.post("/auth/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def register(
    full_name: str = Form(..., min_length=2, max_length=80),
    clinic_or_firm_name: str = Form(..., min_length=2, max_length=120),
    email: str = Form(..., max_length=200),
    phone: str = Form(..., min_length=10, max_length=16),
    password: str = Form(..., min_length=8, max_length=128),
    drug_license: UploadFile = File(...),
    gst_doc: UploadFile = File(...),
    ima_reg: UploadFile = File(...),
):
    """Password sign-up is closed: buyers use Google. Kept only when BUYER_PASSWORD_LOGIN=1 (migration/tests)."""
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
    """Re-upload documents after a rejection; status goes back to 'pending'."""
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
    """KYC documents: only the owner or an admin may open them (others get 404)."""
    if not ObjectId.is_valid(file_id):
        raise HTTPException(status_code=404, detail="File not found")
    scope = {} if user.role == "admin" else {"owner_id": user.id}
    record = await db.files.find_one({"_id": ObjectId(file_id), "is_deleted": False, **scope})
    if not record:
        raise HTTPException(status_code=404, detail="File not found")
    data, _ = await load_file(record["storage_path"])
    safe_name = "".join(c for c in record["original_filename"] if c.isalnum() or c in "._-") or "document"
    return Response(content=data, media_type=record["content_type"],
                    headers={"Content-Disposition": f'inline; filename="{safe_name}"', "Cache-Control": "private, no-store"})
