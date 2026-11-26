# "Continue with Google": verifies the Google ID token the browser receives from Google Sign-In.
#
# The token is checked here (signature, expiry, audience = OUR client id, verified email), so nothing the
# browser claims about the email is trusted. Set GOOGLE_CLIENT_ID in backend/.env (Google Cloud Console >
# APIs & Services > Credentials > OAuth client ID > Web application; add your site as an authorised origin).
from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool

from config import GOOGLE_CLIENT_ID


def _verify_sync(credential: str, client_id: str) -> dict:
    from google.auth.transport import requests as g_requests  # imported here so the app still boots without the library
    from google.oauth2 import id_token
    return id_token.verify_oauth2_token(credential, g_requests.Request(), client_id)


def claims_to_identity(claims: dict) -> dict:
    """Validated claims -> {email, name, sub}. Raises 401 for unverified or incomplete tokens."""
    email = str(claims.get("email", "")).strip().lower()
    if not email or claims.get("email_verified") is not True:
        raise HTTPException(status_code=401, detail="Your Google account email is not verified")
    if claims.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(status_code=401, detail="Google sign-in could not be verified")
    return {"email": email, "name": str(claims.get("name") or email.split("@")[0]).strip()[:80], "sub": str(claims.get("sub", ""))}


async def verify_google_credential(credential: str) -> dict:
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not set up yet (GOOGLE_CLIENT_ID is missing)")
    try:
        claims = await run_in_threadpool(_verify_sync, credential, GOOGLE_CLIENT_ID)
    except Exception:  # bad signature, expired, wrong audience, library missing: all mean "not verified"
        raise HTTPException(status_code=401, detail="Google sign-in could not be verified. Please try again.")
    return claims_to_identity(claims)
