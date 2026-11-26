# Pro subscription via Razorpay Checkout (Test Mode): plans, create order, verify signature.
import hashlib
import hmac
import time
from datetime import datetime, timedelta, timezone

import razorpay
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from starlette.concurrency import run_in_threadpool

from auth import get_current_user, user_out
from catalog import available_plans, get_settings
from config import razorpay_keys
from database import db
from models import CreatePaymentIn, User, VerifyPaymentIn, now_iso

router = APIRouter(prefix="/api/subscription")
PLAN_DAYS = {"monthly": 30, "annual": 365}


@router.get("/plans")
async def plans():
    key_id, secret = razorpay_keys()
    return {"plans": available_plans(await get_settings()), "payments_enabled": bool(key_id and secret)}


def _client() -> razorpay.Client:
    key_id, secret = razorpay_keys()
    if not (key_id and secret):
        raise HTTPException(status_code=503, detail="Online payments are not configured yet. Please contact Med-Edge.")
    return razorpay.Client(auth=(key_id, secret))


@router.post("/create-order")
async def create_payment_order(body: CreatePaymentIn, user: User = Depends(get_current_user)):
    if user.role == "admin":
        raise HTTPException(status_code=400, detail="Admin accounts already have full access")
    if user.kyc_status != "verified":
        raise HTTPException(status_code=403, detail="Your KYC must be verified before upgrading to Pro")
    plan = next((p for p in available_plans(await get_settings()) if p["id"] == body.plan), None)
    if not plan:
        raise HTTPException(status_code=400, detail="This plan is not available right now")
    client = _client()
    amount = int(round(plan["price"] * 100))  # paise
    try:
        order = await run_in_threadpool(client.order.create, {
            "amount": amount, "currency": "INR", "receipt": f"pro_{user.id[-10:]}_{int(time.time())}",
            "notes": {"user_id": user.id, "plan": plan["id"]},
        })
    except Exception:
        raise HTTPException(status_code=502, detail="Could not start the payment. Please try again.")
    await db.payments.insert_one({"razorpay_order_id": order["id"], "user_id": user.id, "plan": plan["id"],
                                  "days": plan["days"], "amount": amount, "status": "created", "created_at": now_iso()})
    return {"order_id": order["id"], "amount": amount, "currency": "INR", "key_id": razorpay_keys()[0],
            "plan": plan, "prefill": {"name": user.full_name, "email": user.email, "contact": user.phone}}


@router.post("/verify")
async def verify_payment(body: VerifyPaymentIn, user: User = Depends(get_current_user)):
    payment = await db.payments.find_one({"razorpay_order_id": body.razorpay_order_id, "user_id": user.id})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    if payment["status"] == "paid":
        return user_out(user)
    secret = razorpay_keys()[1]
    expected = hmac.new(secret.encode(), f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode(), hashlib.sha256).hexdigest()
    if not secret or not hmac.compare_digest(expected, body.razorpay_signature):
        raise HTTPException(status_code=400, detail="Payment verification failed")
    claimed = await db.payments.find_one_and_update(
        {"_id": payment["_id"], "status": "created"},
        {"$set": {"status": "paid", "razorpay_payment_id": body.razorpay_payment_id, "paid_at": now_iso()}})
    if claimed:
        now = datetime.now(timezone.utc)
        current = datetime.fromisoformat(user.pro_expires_at) if user.pro_expires_at else now
        expires = max(now, current) + timedelta(days=payment["days"])  # renewals extend the period
        await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {
            "role": "pro_user", "pro_plan": payment["plan"], "pro_expires_at": expires.isoformat()}})
    return user_out(User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)})))
