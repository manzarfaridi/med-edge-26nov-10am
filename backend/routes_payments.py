# Pro subscription via Razorpay Standard Checkout: plans, create INR order, verify HMAC-SHA256 signature, activate Pro.
# Live keys (backend/.env): RAZORPAY_KEY_ID=rzp_live_xxx  RAZORPAY_KEY_SECRET=xxx  (rzp_test_xxx keys for Test Mode).
# Payment methods shown (UPI intent/QR/ID, cards incl. RuPay/Amex/international, netbanking, wallets) follow what is
# enabled on the Razorpay account (Dashboard > Account & Settings > Payment methods); checkout requests all of them.
# Simulated Test Checkout: with RAZORPAY_SIMULATION=1 and no keys, orders are created locally and signed with a
# server-only simulation secret, so the same signature check + Pro activation run end to end. Never set it on live.
import hashlib
import hmac
import secrets
import time
from typing import Literal
from datetime import datetime, timedelta, timezone

import razorpay
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from auth import get_current_user, user_out
from catalog import available_plans, get_settings
from config import JWT_SECRET, razorpay_keys, razorpay_simulated
from database import db
from models import CreatePaymentIn, User, VerifyPaymentIn, now_iso

router = APIRouter(prefix="/api/subscription")
PLAN_DAYS = {"monthly": 30, "annual": 365}


SIM_PREFIX = "order_sim_"


def _sim_secret() -> str:
    return hashlib.sha256(f"razorpay-simulation:{JWT_SECRET}".encode()).hexdigest()


def _signature(secret: str, order_id: str, payment_id: str) -> str:
    return hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()


@router.get("/plans")
async def plans():
    key_id, secret = razorpay_keys()
    live = bool(key_id and secret)
    return {"plans": available_plans(await get_settings()), "payments_enabled": live or razorpay_simulated(),
            "simulated": not live and razorpay_simulated()}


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
    amount = int(round(plan["price"] * 100))  # paise
    prefill = {"name": user.full_name, "email": user.email, "contact": user.phone}
    if razorpay_simulated():
        order_id = f"{SIM_PREFIX}{secrets.token_hex(7)}"
        await db.payments.insert_one({"razorpay_order_id": order_id, "user_id": user.id, "plan": plan["id"], "days": plan["days"],
                                      "amount": amount, "currency": "INR", "status": "created", "simulated": True, "created_at": now_iso()})
        return {"order_id": order_id, "amount": amount, "currency": "INR", "key_id": "", "simulated": True, "plan": plan, "prefill": prefill}
    client = _client()
    try:
        order = await run_in_threadpool(client.order.create, {
            "amount": amount, "currency": "INR", "receipt": f"pro_{user.id[-10:]}_{int(time.time())}",
            "notes": {"user_id": user.id, "plan": plan["id"]},
        })
    except Exception:
        raise HTTPException(status_code=502, detail="Could not start the payment. Please try again.")
    await db.payments.insert_one({"razorpay_order_id": order["id"], "user_id": user.id, "plan": plan["id"], "days": plan["days"],
                                  "amount": amount, "currency": "INR", "status": "created", "simulated": False, "created_at": now_iso()})
    return {"order_id": order["id"], "amount": amount, "currency": "INR", "key_id": razorpay_keys()[0], "simulated": False,
            "plan": plan, "prefill": prefill}


class SimulatePayIn(BaseModel):
    order_id: str = Field(min_length=5, max_length=100)
    method: Literal["upi", "card", "netbanking", "wallet"] = "upi"


@router.post("/simulate-pay")
async def simulate_pay(body: SimulatePayIn, user: User = Depends(get_current_user)):
    """Simulated Test Checkout only: plays Razorpay's part and returns a signed payment the client then sends to /verify."""
    if not razorpay_simulated() or not body.order_id.startswith(SIM_PREFIX):
        raise HTTPException(status_code=404, detail="Simulated checkout is not available")
    payment = await db.payments.find_one({"razorpay_order_id": body.order_id, "user_id": user.id, "simulated": True})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    payment_id = f"pay_sim_{secrets.token_hex(7)}"
    await db.payments.update_one({"_id": payment["_id"]}, {"$set": {"method": body.method}})
    return {"razorpay_order_id": body.order_id, "razorpay_payment_id": payment_id,
            "razorpay_signature": _signature(_sim_secret(), body.order_id, payment_id)}


@router.post("/verify")
async def verify_payment(body: VerifyPaymentIn, user: User = Depends(get_current_user)):
    payment = await db.payments.find_one({"razorpay_order_id": body.razorpay_order_id, "user_id": user.id})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    if payment["status"] == "paid":
        return user_out(user)
    secret = _sim_secret() if payment.get("simulated") and razorpay_simulated() else razorpay_keys()[1]
    if not secret or (payment.get("simulated") and not razorpay_simulated()):
        raise HTTPException(status_code=400, detail="Payment verification failed")
    if not hmac.compare_digest(_signature(secret, body.razorpay_order_id, body.razorpay_payment_id), body.razorpay_signature):
        await db.payments.update_one({"_id": payment["_id"], "status": "created"}, {"$set": {"status": "failed", "failed_at": now_iso()}})
        raise HTTPException(status_code=400, detail="Payment verification failed")
    claimed = await db.payments.find_one_and_update(
        {"_id": payment["_id"], "status": "created"},
        {"$set": {"status": "paid", "razorpay_payment_id": body.razorpay_payment_id,
                  "razorpay_signature": body.razorpay_signature, "paid_at": now_iso()}})
    if claimed:
        now = datetime.now(timezone.utc)
        current = datetime.fromisoformat(user.pro_expires_at) if user.pro_expires_at else now
        expires = max(now, current) + timedelta(days=payment["days"])  # renewals extend the period
        await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {
            "role": "pro_user", "pro_plan": payment["plan"], "pro_expires_at": expires.isoformat()}})
    return user_out(User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)})))
