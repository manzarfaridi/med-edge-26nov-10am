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
# Old buyer accounts with a password can still log in with it only if this is 1 (staff = admin/distributor always can)
BUYER_PASSWORD_LOGIN = os.environ.get("BUYER_PASSWORD_LOGIN", "0") == "1"

# Default admin account, created/refreshed at startup
ADMIN_EMAIL = os.environ["ADMIN_EMAIL"].strip().lower()
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]

# Site settings used the first time the database is seeded
DEFAULT_WHATSAPP_NUMBER = os.environ["DEFAULT_WHATSAPP_NUMBER"]
DEFAULT_SHOP_PHONE = os.environ["DEFAULT_SHOP_PHONE"]
DEFAULT_HERO_BG_IMAGE_URL = os.environ["DEFAULT_HERO_BG_IMAGE_URL"]

# Emergent managed object storage (KYC documents)
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STORAGE_APP_NAME = os.environ.get("STORAGE_APP_NAME", "med-edge")

# Razorpay (Test Mode). Payments stay disabled until both keys are set.
def razorpay_keys() -> tuple[str, str]:
    return os.environ.get("RAZORPAY_KEY_ID", "").strip(), os.environ.get("RAZORPAY_KEY_SECRET", "").strip()
