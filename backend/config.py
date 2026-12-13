# Central configuration: every value comes from backend/.env (or the platform env).
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
# Comma-separated list of allowed site origins, e.g. https://bihardrugsagency.com,https://www.bihardrugsagency.com
CORS_ORIGINS = [o.strip().rstrip("/") for o in os.environ.get("CORS_ORIGINS", "*").split(",") if o.strip()] or ["*"]
# How many reverse proxies sit in front of the API (0 = none, trust nothing in X-Forwarded-For)
TRUSTED_PROXY_COUNT = int(os.environ.get("TRUSTED_PROXY_COUNT", "1"))

# Login tokens (users + admin)
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_EXPIRE_HOURS = int(os.environ.get("JWT_EXPIRE_HOURS", "72"))

# Google sign-in (buyers). Leave empty to disable the button.
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()

# Mobile SMS OTP login (buyers). SMS_PROVIDER = fast2sms | msg91 | twilio.
#   fast2sms: SMS_API_KEY = API key; SMS_SENDER_ID + SMS_DLT_TEMPLATE_ID for the DLT route (else the "otp" route)
#   msg91:    SMS_API_KEY = authkey; SMS_DLT_TEMPLATE_ID = MSG91 OTP template id
#   twilio:   SMS_API_KEY = "ACCOUNT_SID:AUTH_TOKEN"; SMS_SENDER_ID = Twilio phone number (+1...)
SMS_PROVIDER = os.environ.get("SMS_PROVIDER", "").strip().lower()
SMS_API_KEY = os.environ.get("SMS_API_KEY", "").strip()
SMS_SENDER_ID = os.environ.get("SMS_SENDER_ID", "").strip()
SMS_DLT_TEMPLATE_ID = os.environ.get("SMS_DLT_TEMPLATE_ID", "").strip()
# OTP Dev Mode: with no SMS gateway, the OTP is logged and shown in the sign-in window. Trial/preview servers ONLY.
OTP_DEV_MODE = os.environ.get("OTP_DEV_MODE", "0") == "1" and not (SMS_PROVIDER and SMS_API_KEY)
SMS_ENABLED = bool(SMS_PROVIDER and SMS_API_KEY)

# Optional WhatsApp Cloud API (Meta) for automatic KYC alerts; one-click wa.me links always work without it.
WHATSAPP_CLOUD_TOKEN = os.environ.get("WHATSAPP_CLOUD_TOKEN", "").strip()
WHATSAPP_PHONE_NUMBER_ID = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "").strip()

# Default admin account, created/refreshed at startup
ADMIN_EMAIL = os.environ["ADMIN_EMAIL"].strip().lower()
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]

# Site settings used the first time the database is seeded
DEFAULT_WHATSAPP_NUMBER = os.environ["DEFAULT_WHATSAPP_NUMBER"]
DEFAULT_SHOP_PHONE = os.environ["DEFAULT_SHOP_PHONE"]
DEFAULT_HERO_BG_IMAGE_URL = os.environ["DEFAULT_HERO_BG_IMAGE_URL"]

# Search protection ("I'm not a robot") for visitors who are not logged in:
#   builtin = a checkbox with a small proof-of-work, no outside service (default) | turnstile | recaptcha | off
SEARCH_CHECK = os.environ.get("SEARCH_CHECK", "builtin").strip().lower()
SEARCH_PUZZLE_BITS = int(os.environ.get("SEARCH_PUZZLE_BITS", "16"))      # difficulty of the builtin check (16 = about half a second)
SEARCH_PASS_MINUTES = int(os.environ.get("SEARCH_PASS_MINUTES", "30"))    # how long one successful check lasts
CAPTCHA_SITE_KEY = os.environ.get("CAPTCHA_SITE_KEY", "").strip()         # only for turnstile / recaptcha
CAPTCHA_SECRET_KEY = os.environ.get("CAPTCHA_SECRET_KEY", "").strip()

# Emergent managed object storage (KYC documents)
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STORAGE_APP_NAME = os.environ.get("STORAGE_APP_NAME", "med-edge")

# Razorpay (Test Mode). Payments stay disabled until both keys are set.
def razorpay_keys() -> tuple[str, str]:
    return os.environ.get("RAZORPAY_KEY_ID", "").strip(), os.environ.get("RAZORPAY_KEY_SECRET", "").strip()


def razorpay_simulated() -> bool:
    """Simulated Test Checkout: only when RAZORPAY_SIMULATION=1 AND no real keys are set. Never enable on the live site."""
    return os.environ.get("RAZORPAY_SIMULATION", "0") == "1" and not all(razorpay_keys())
