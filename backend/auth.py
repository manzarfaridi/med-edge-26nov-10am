# Email/password auth: bcrypt hashing, JWT tokens, user/admin dependencies, lockout.
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from catalog import available_plans, get_settings
from config import JWT_EXPIRE_HOURS, JWT_SECRET
from view_as import view_as_claims
from database import db
from models import User

bearer = HTTPBearer(auto_error=False)
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Brute-force guard: 5 failures per (email, IP) or 20 per email in 15 minutes
MAX_ATTEMPTS = 5
MAX_EMAIL_ATTEMPTS = 20
LOCK_SECONDS = 15 * 60
_failed: dict[str, list[float]] = {}


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


def create_token(user_id: str) -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS)
    return jwt.encode({"sub": user_id, "type": "access", "exp": exp}, JWT_SECRET, algorithm="HS256")


def create_view_as_token(user_id: str, admin_id: str, company_id: str) -> tuple[str, str]:
    """A 30-minute login token for `user_id` that the server treats as READ-ONLY (see view_as.py). Returns (token, session id)."""
    import uuid
    jti = uuid.uuid4().hex
    claims = view_as_claims(user_id, admin_id, company_id, jti, datetime.now(timezone.utc))
    return jwt.encode(claims, JWT_SECRET, algorithm="HS256"), jti


def token_claims(authorization: Optional[str]) -> dict:
    """The verified claims of a Bearer token, or {} for anything missing, expired or forged."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return {}
    try:
        return jwt.decode(authorization[7:].strip(), JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        return {}


def _recent(key: str, now: float) -> list[float]:
    hits = [t for t in _failed.get(key, []) if now - t < LOCK_SECONDS]
    if hits:
        _failed[key] = hits
    else:
        _failed.pop(key, None)
    return hits


def check_lockout(email: str, ip: str) -> None:
    now = time.time()
    if len(_recent(f"{email}|{ip}", now)) >= MAX_ATTEMPTS or len(_recent(email, now)) >= MAX_EMAIL_ATTEMPTS:
        raise HTTPException(status_code=429, detail="Too many failed attempts. Try again in 15 minutes.")


def record_failure(email: str, ip: str) -> None:
    now = time.time()
    for key in (f"{email}|{ip}", email):
        _failed.setdefault(key, []).append(now)


def clear_failures(email: str, ip: str) -> None:
    _failed.pop(f"{email}|{ip}", None)


def _expiry(user: User) -> Optional[datetime]:
    try:
        dt = datetime.fromisoformat(user.pro_expires_at) if user.pro_expires_at else None
    except ValueError:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt and dt.tzinfo is None else dt


def is_pro(user: Optional[User]) -> bool:
    """Pro = admin, or pro_user with verified KYC and an unexpired plan."""
    if not user:
        return False
    if user.role == "admin":
        return True
    if user.role != "pro_user" or user.kyc_status != "verified":
        return False
    expires = _expiry(user)
    return bool(expires and expires > datetime.now(timezone.utc))


def effective_role(user: User) -> str:
    if user.role == "pro_user" and not is_pro(user):
        return "free_user"
    return user.role


def user_out(user: User) -> dict:
    """Safe user payload (never includes password_hash)."""
    data = user.model_dump(exclude={"password_hash"})
    data["effective_role"] = effective_role(user)
    data["is_pro"] = is_pro(user)
    data["kyc_submitted"] = bool(user.kyc_proof_type or user.drug_license_url or user.gst_doc_url or user.ima_reg_url)
    return data


async def _user_from_token(creds: Optional[HTTPAuthorizationCredentials]) -> Optional[User]:
    """The user behind a Bearer token, re-read from the DB every request (suspended users included)."""
    if not creds:
        return None
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    sub = payload.get("sub", "")
    if payload.get("type") != "access" or not ObjectId.is_valid(sub):
        return None
    doc = await db.users.find_one({"_id": ObjectId(sub)})
    return User.from_mongo(doc) if doc else None


async def get_optional_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> Optional[User]:
    """Current user, or None. A suspended account counts as logged out on public pages."""
    user = await _user_from_token(creds)
    return user if user and user.status == "active" else None


async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> User:
    user = await _user_from_token(creds)
    if not user:
        raise HTTPException(status_code=401, detail="Please log in to continue")
    if user.status != "active":
        raise HTTPException(status_code=403, detail="This account is suspended. Please contact Med-Edge.")
    return user


async def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access only")
    return user


async def has_full_access(user: Optional[User]) -> bool:
    """Full product page: Pro members, or ANY KYC-verified user when admin has hidden every paid plan."""
    if is_pro(user):
        return True
    return bool(user and user.kyc_status == "verified" and not available_plans(await get_settings()))


async def require_pro(user: User = Depends(get_current_user)) -> User:
    if not await has_full_access(user):
        raise HTTPException(status_code=403, detail="Med-Edge Pro membership required")
    return user
