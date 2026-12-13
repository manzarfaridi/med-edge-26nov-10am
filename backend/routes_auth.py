# Account routes: passwordless buyer sign-in (Google / SMS OTP), staff login, me, single-proof KYC, private file download, self profile/address/delete.
import hashlib
import hmac
import logging
import re
import secrets
import time
from datetime import datetime, timedelta, timezone

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from auth import (EMAIL_RE, check_lockout, clear_failures, create_token, get_current_user, record_failure,
                  user_out, verify_password)
from database import db
from config import GOOGLE_CLIENT_ID, JWT_SECRET, OTP_DEV_MODE, SMS_ENABLED
from google_auth import verify_google_credential
from models import GoogleIn, LoginIn, User, now_iso
from permissions import STAFF_ROLES
from ratelimit import client_ip, rate_limit
from catalog import get_settings
from sms import send_otp_sms
from whatsapp import send_whatsapp_background, submitted_message, wa_link
from storage import delete_owner_kyc_files, load_file, read_kyc_upload, save_kyc_file

router = APIRouter(prefix="/api")
logger = logging.getLogger("med-edge")

def phone10_of(phone: str) -> str:
    """'+91 98765-43210' / '09876543210' / '9876543210' -> '9876543210' (or '' when it is not an Indian mobile)."""
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if re.fullmatch(r"[6-9]\d{9}", digits) else ""


async def find_user_by_phone(p10: str) -> dict | None:
    doc = await db.users.find_one({"phone10": p10})
    if doc:
        return doc
    # older accounts saved the phone as typed ("+91 98765 43210"): match the same 10 digits with any separators
    loose = "\\D*".join(p10)
    doc = await db.users.find_one({"phone": {"$regex": f"(^|\\D){loose}\\D*$"}})
    if doc:
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"phone10": p10}})
    return doc


def landing_for(user: User) -> str:
    return {"admin": "/admin", "company": "/company", "distributor": "/distributor", "rep": "/rep"}.get(user.role, "/account")


def session_payload(user: User) -> dict:
    return {"token": create_token(user.id), "user": user_out(user), "redirect": landing_for(user)}


async def _create_buyer(full_name: str, firm: str, email: str, phone: str, **extra):
    """Quick buyer sign-up with basic details only. KYC is completed later from /account (POST /api/me/kyc-single)."""
    p10 = phone10_of(phone)
    if not p10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit Indian mobile number")
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    if await find_user_by_phone(p10):
        raise HTTPException(status_code=409, detail="An account with this mobile number already exists. Please log in with OTP.")
    user = User(full_name=full_name.strip(), clinic_or_firm_name=firm.strip(), email=email, phone=f"+91 {p10}", phone10=p10, **extra)
    try:
        res = await db.users.insert_one(user.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    return session_payload(User.from_mongo(await db.users.find_one({"_id": res.inserted_id})))


@router.get("/auth/config")
async def auth_config():
    return {"google_client_id": GOOGLE_CLIENT_ID, "otp_enabled": SMS_ENABLED or OTP_DEV_MODE, "otp_dev_mode": OTP_DEV_MODE}


# ---------------- Option A: Continue with Google ----------------
@router.post("/auth/google", dependencies=[Depends(rate_limit("google-login", 30, 600))])
async def google_login(body: GoogleIn):
    """Existing account (any role) -> logged in. New email -> {needs_registration} so the site asks for firm + phone."""
    ident = await verify_google_credential(body.credential)
    doc = await db.users.find_one({"email": ident["email"]})
    if not doc:
        return {"needs_registration": True, "email": ident["email"], "name": ident["name"]}
    user = User.from_mongo(doc)
    if user.status != "active":
        raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
    if ident["sub"] and doc.get("google_sub") != ident["sub"]:
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"google_sub": ident["sub"]}})
    return session_payload(user)


@router.post("/auth/google/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def google_register(
    credential: str = Form(..., min_length=20, max_length=4000),
    full_name: str = Form(..., min_length=2, max_length=80),
    clinic_or_firm_name: str = Form(..., min_length=2, max_length=120),
    phone: str = Form(..., min_length=10, max_length=16),
):
    ident = await verify_google_credential(credential)
    return await _create_buyer(full_name, clinic_or_firm_name, ident["email"], phone, google_sub=ident["sub"])


# ---------------- Option B: Mobile SMS OTP (passwordless) ----------------
OTP_TTL = 300          # seconds an OTP is valid
OTP_RESEND_AFTER = 30  # seconds before another OTP can be requested
OTP_MAX_ATTEMPTS = 3
OTP_MAX_PER_HOUR = 5


class OtpSendIn(BaseModel):
    phone: str = Field(min_length=10, max_length=16)


class OtpVerifyIn(BaseModel):
    phone: str = Field(min_length=10, max_length=16)
    otp: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class OtpRegisterIn(BaseModel):
    registration_token: str = Field(min_length=20, max_length=1000)
    full_name: str = Field(min_length=2, max_length=80)
    clinic_or_firm_name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=5, max_length=200)


def _otp_hash(p10: str, code: str) -> str:
    return hashlib.sha256(f"{p10}:{code}:{JWT_SECRET}".encode()).hexdigest()


def _valid_phone(phone: str) -> str:
    p10 = phone10_of(phone)
    if not p10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit Indian mobile number")
    return p10


@router.post("/auth/otp/send", dependencies=[Depends(rate_limit("otp-send", 10, 600))])
async def otp_send(body: OtpSendIn):
    if not (SMS_ENABLED or OTP_DEV_MODE):
        raise HTTPException(status_code=503, detail="SMS login is not set up yet. Please continue with Google.")
    p10 = _valid_phone(body.phone)
    now = datetime.now(timezone.utc)
    last = await db.otp_codes.find_one({"phone10": p10}, sort=[("created_at", -1)])
    if last and (now - last["created_at"].replace(tzinfo=timezone.utc)).total_seconds() < OTP_RESEND_AFTER:
        wait = OTP_RESEND_AFTER - int((now - last["created_at"].replace(tzinfo=timezone.utc)).total_seconds())
        raise HTTPException(status_code=429, detail=f"Please wait {wait}s before requesting a new OTP")
    if await db.otp_codes.count_documents({"phone10": p10, "created_at": {"$gt": now - timedelta(hours=1)}}) >= OTP_MAX_PER_HOUR:
        raise HTTPException(status_code=429, detail="Too many OTP requests for this number. Please try again in an hour.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    if SMS_ENABLED:
        await send_otp_sms(p10, code)
    else:
        logger.warning("OTP DEV MODE: login OTP for +91 %s is %s (no SMS gateway configured)", p10, code)
    await db.otp_codes.update_many({"phone10": p10, "used": False}, {"$set": {"used": True}})  # only the newest OTP works
    await db.otp_codes.insert_one({"phone10": p10, "code_hash": _otp_hash(p10, code), "attempts": 0, "used": False,
                                   "created_at": now, "expires_at": now + timedelta(seconds=OTP_TTL)})
    out = {"sent": True, "phone": f"+91 {p10}", "expires_in": OTP_TTL, "resend_in": OTP_RESEND_AFTER, "dev_mode": OTP_DEV_MODE}
    if OTP_DEV_MODE:
        out["dev_otp"] = code
    return out


@router.post("/auth/otp/verify", dependencies=[Depends(rate_limit("otp-verify", 30, 600))])
async def otp_verify(body: OtpVerifyIn):
    p10 = _valid_phone(body.phone)
    now = datetime.now(timezone.utc)
    rec = await db.otp_codes.find_one({"phone10": p10, "used": False}, sort=[("created_at", -1)])
    if not rec or rec["expires_at"].replace(tzinfo=timezone.utc) < now:
        raise HTTPException(status_code=400, detail="This OTP has expired. Please request a new one.")
    if rec["attempts"] >= OTP_MAX_ATTEMPTS:
        raise HTTPException(status_code=429, detail="Too many wrong attempts. Please request a new OTP.")
    if not hmac.compare_digest(rec["code_hash"], _otp_hash(p10, body.otp)):
        attempts = rec["attempts"] + 1
        await db.otp_codes.update_one({"_id": rec["_id"]}, {"$set": {"attempts": attempts, "used": attempts >= OTP_MAX_ATTEMPTS}})
        left = OTP_MAX_ATTEMPTS - attempts
        raise HTTPException(status_code=400, detail=f"Incorrect OTP. {left} attempt{'s' if left != 1 else ''} left." if left
                            else "Incorrect OTP. Please request a new one.")
    claimed = await db.otp_codes.update_one({"_id": rec["_id"], "used": False}, {"$set": {"used": True, "verified_at": now}})
    if not claimed.modified_count:
        raise HTTPException(status_code=400, detail="This OTP was already used. Please request a new one.")
    doc = await find_user_by_phone(p10)
    if doc:
        user = User.from_mongo(doc)
        if user.status != "active":
            raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
        return session_payload(user)
    reg = jwt.encode({"sub": p10, "type": "otp_register", "exp": now + timedelta(minutes=15)}, JWT_SECRET, algorithm="HS256")
    return {"needs_registration": True, "phone": f"+91 {p10}", "registration_token": reg}


@router.post("/auth/otp/register", status_code=201, dependencies=[Depends(rate_limit("register", 10, 3600))])
async def otp_register(body: OtpRegisterIn):
    """New buyer after a verified OTP: the phone comes from the signed registration token (never from the form)."""
    try:
        claims = jwt.decode(body.registration_token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Your mobile verification expired. Please verify the OTP again.")
    if claims.get("type") != "otp_register" or not phone10_of(claims.get("sub", "")):
        raise HTTPException(status_code=401, detail="Your mobile verification expired. Please verify the OTP again.")
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address")
    return await _create_buyer(body.full_name, body.clinic_or_firm_name, email, claims["sub"])


# ---------------- Staff login (admin / company / distributor / rep panels) ----------------
@router.post("/auth/login")
async def login(body: LoginIn, request: Request):
    email = body.email.strip().lower()
    ip = client_ip(request)
    check_lockout(email, ip)
    doc = await db.users.find_one({"email": email})
    if not doc or not verify_password(body.password, doc.get("password_hash", "")):
        record_failure(email, ip)
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    user = User.from_mongo(doc)
    if user.status != "active":
        raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
    if user.role not in STAFF_ROLES:
        raise HTTPException(status_code=403, detail="Buyers sign in with mobile OTP or Google.")
    clear_failures(email, ip)
    return session_payload(user)


@router.get("/auth/me")
async def me(user: User = Depends(get_current_user)):
    return user_out(user)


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
    user = User.from_mongo(doc)
    return {**user_out(user), "kyc_documents": kyc_docs, "kyc_whatsapp_link": await _kyc_whatsapp_link(user)}


@router.put("/me/address")
async def update_my_address(body: AddressUpdateIn, user: User = Depends(get_current_user)):
    p10 = phone10_of(body.phone)
    if not p10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit Indian mobile number")
    other = await find_user_by_phone(p10)
    if other and str(other["_id"]) != user.id:
        raise HTTPException(status_code=409, detail="This mobile number is already used by another account")
    if body.pin_code.strip() and not re.fullmatch(r"\d{6}", body.pin_code.strip()):
        raise HTTPException(status_code=400, detail="The PIN code must be 6 digits")
    updates = {
        "full_name": body.full_name.strip(),
        "phone": f"+91 {p10}",
        "phone10": p10,
        "clinic_or_firm_name": body.clinic_or_firm_name.strip(),
        "address": body.address.strip(),
        "city": body.city.strip(),
        "pin_code": body.pin_code.strip(),
    }
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": updates})
    return user_out(User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)})))


@router.delete("/me/account")
async def delete_my_account(body: DeleteAccountIn, user: User = Depends(get_current_user)):
    if user.role in STAFF_ROLES:
        raise HTTPException(status_code=403, detail="Staff accounts cannot be deleted here. Please contact the admin.")
    if not body.confirm_delete_data:
        raise HTTPException(status_code=400, detail="Please tick the confirmation checkbox to delete your data and profile")
    await delete_owner_kyc_files(user.id)
    await db.notifications.delete_many({"user_id": user.id})
    await db.sample_requisitions.delete_many({"user_id": user.id})
    await db.users.delete_one({"_id": ObjectId(user.id)})
    return {"deleted": True}


# ---------------- Single-proof KYC (5 options) ----------------
SINGLE_KYC_LABELS = {  # proof_type -> (user url field, label, registration number required)
    "pharmacy_20a_20b": ("drug_license_url", "Pharmacy Drug License (20A & 20B)", True),
    "gst": ("gst_doc_url", "GST Certificate", True),
    "mci": ("ima_reg_url", "MCI / Medical Council of India Registration", True),
    "ot_nursing_ref": ("ima_reg_url", "O.T. / Nursing Student (Only for References)", True),
    "medical_student_id": ("ima_reg_url", "Medical Student College ID Card", False),
}


_kyc_hits: dict[str, list[float]] = {}


def _kyc_rate_limit(user_id: str, limit: int = 10, window: int = 3600) -> None:
    """Per-buyer limit on KYC uploads (not per IP, so clinics behind one network are not blocked together)."""
    now = time.time()
    hits = [t for t in _kyc_hits.get(user_id, []) if t > now - window]
    if len(hits) >= limit:
        raise HTTPException(status_code=429, detail="Too many KYC uploads. Please try again later.")
    hits.append(now)
    _kyc_hits[user_id] = hits


@router.post("/me/kyc-single")
async def submit_single_kyc(
    proof_type: str = Form(..., min_length=2, max_length=40),
    institution_name: str = Form(..., min_length=2, max_length=140),
    registration_number: str = Form("", max_length=80),
    terms_accepted: str = Form(...),
    document: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    if user.role in STAFF_ROLES:
        raise HTTPException(status_code=403, detail="KYC is only for buyer accounts")
    if terms_accepted.lower() not in ("true", "1", "yes", "on"):
        raise HTTPException(status_code=400, detail="Please accept the Terms & Conditions to proceed")
    if proof_type not in SINGLE_KYC_LABELS:
        raise HTTPException(status_code=400, detail="Invalid KYC proof type selected")
    if user.kyc_status == "verified":
        raise HTTPException(status_code=400, detail="Your KYC is already verified")
    if user.kyc_status == "pending" and user_out(user)["kyc_submitted"]:
        raise HTTPException(status_code=400, detail="Your KYC is already under review")
    url_field, label, needs_reg = SINGLE_KYC_LABELS[proof_type]
    reg_no = registration_number.strip()
    if needs_reg and len(reg_no) < 2:
        raise HTTPException(status_code=400, detail="Please enter the registration / licence number")
    if not document or not document.filename:
        raise HTTPException(status_code=400, detail="Please upload a valid KYC document (PDF, JPG, or PNG)")

    data, ext, ctype = await read_kyc_upload(document, label)
    _kyc_rate_limit(user.id)  # counted only once the form and file are valid
    # a resubmission replaces the earlier (rejected) proof: old files are removed so admin sees one current proof
    await delete_owner_kyc_files(user.id)
    file_url = await save_kyc_file(user.id, proof_type, document.filename, data, ext, ctype)
    updates = {
        "drug_license_url": "", "gst_doc_url": "", "ima_reg_url": "",
        url_field: file_url,
        "kyc_proof_type": proof_type,
        "kyc_proof_label": label,
        "kyc_registration_number": reg_no if needs_reg else "",
        "kyc_institution_name": institution_name.strip(),
        "kyc_submitted_at": now_iso(),
        "kyc_status": "pending",
        "admin_remarks": "",
    }
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": updates})
    await db.notifications.update_many({"user_id": user.id, "kind": "kyc", "dismissed": False}, {"$set": {"dismissed": True}})
    fresh = User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)}))
    admin_number = (await get_settings()).whatsapp_order_number
    send_whatsapp_background(admin_number, submitted_message(fresh.full_name, fresh.clinic_or_firm_name, fresh.phone, label))
    return {**user_out(fresh), "kyc_whatsapp_link": await _kyc_whatsapp_link(fresh)}


async def _kyc_whatsapp_link(user: User) -> str:
    """Buyer-side one-click WhatsApp to Med-Edge about their KYC (under review / not approved)."""
    if user.role in STAFF_ROLES or user.kyc_status == "verified" or not user_out(user)["kyc_submitted"]:
        return ""
    number = (await get_settings()).whatsapp_order_number
    if user.kyc_status == "rejected":
        text = f"Hello Med-Edge,\nMy KYC ({user.kyc_proof_label}) was not approved. Remarks: {user.admin_remarks or '-'}.\nName: {user.full_name}\nPhone: {user.phone}"
    else:
        text = submitted_message(user.full_name, user.clinic_or_firm_name, user.phone, user.kyc_proof_label or "KYC document")
    return wa_link(number, text)
