# "I'm not a robot" check for the public search box (/api/search-check/...), and the guard used by the search route.
#
# SEARCH_CHECK in backend/.env:  builtin (default: proof-of-work checkbox, no outside service) | turnstile | recaptcha | off
# For turnstile / recaptcha also set CAPTCHA_SITE_KEY and CAPTCHA_SECRET_KEY. Logged-in users are never asked.
import asyncio
import json
import logging
import urllib.parse
import urllib.request
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from config import CAPTCHA_SECRET_KEY, CAPTCHA_SITE_KEY, JWT_SECRET, SEARCH_CHECK, SEARCH_PASS_MINUTES, SEARCH_PUZZLE_BITS
from models import User
from ratelimit import client_ip, rate_limit
from searchguard import UsedChallenges, check_pass, check_solution, make_challenge, make_pass

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/search-check")
SECRET = f"{JWT_SECRET}:search-check"
_used = UsedChallenges()
PROVIDERS = {
    "turnstile": "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    "recaptcha": "https://www.google.com/recaptcha/api/siteverify",
}


class VerifyIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    challenge: Optional[dict] = None
    answer: Optional[str] = Field(default=None, max_length=20)
    token: Optional[str] = Field(default=None, max_length=4000)  # from Turnstile / reCAPTCHA


def search_check_enabled() -> bool:
    return SEARCH_CHECK in ("builtin", "turnstile", "recaptcha") and (SEARCH_CHECK == "builtin" or bool(CAPTCHA_SITE_KEY and CAPTCHA_SECRET_KEY))


async def require_search_pass(request: Request, user: Optional[User]) -> None:
    """Used by the search route. Logged-in users pass; everyone else needs a valid pass (HTTP 428 = please confirm)."""
    if not search_check_enabled() or user is not None:
        return
    if check_pass(SECRET, request.headers.get("x-search-pass", "")):
        return
    raise HTTPException(status_code=428, detail="Please confirm you are not a robot to use search.")


@router.get("/config")
async def search_check_config():
    mode = SEARCH_CHECK if search_check_enabled() else "off"
    return {"mode": mode, "site_key": CAPTCHA_SITE_KEY if mode in PROVIDERS else "", "pass_minutes": SEARCH_PASS_MINUTES}


@router.post("/challenge", dependencies=[Depends(rate_limit("sc-challenge", 30, 600))])
async def search_check_challenge():
    if SEARCH_CHECK != "builtin":
        raise HTTPException(status_code=404, detail="Not available")
    return make_challenge(SECRET, SEARCH_PUZZLE_BITS)


def _provider_verify(token: str, ip: str) -> bool:
    data = urllib.parse.urlencode({"secret": CAPTCHA_SECRET_KEY, "response": token, "remoteip": ip}).encode()
    with urllib.request.urlopen(urllib.request.Request(PROVIDERS[SEARCH_CHECK], data=data), timeout=6) as res:  # noqa: S310 (fixed https URLs)
        return bool(json.loads(res.read()).get("success"))


@router.post("/verify", dependencies=[Depends(rate_limit("sc-verify", 20, 600))])
async def search_check_verify(body: VerifyIn, request: Request):
    if not search_check_enabled():
        return {"pass": "", "expires_in": 0}
    if SEARCH_CHECK == "builtin":
        problem = check_solution(SECRET, body.challenge, body.answer)
        if problem or not _used.take(str(body.challenge.get("nonce")), int(body.challenge.get("exp", 0)), __import__("time").time()):
            logger.info("search check refused (%s) from %s", problem or "reused", client_ip(request))
            raise HTTPException(status_code=400, detail="The check did not pass. Please try again.")
    else:
        if not body.token:
            raise HTTPException(status_code=400, detail="The check did not pass. Please try again.")
        try:
            ok = await asyncio.to_thread(_provider_verify, body.token, client_ip(request))
        except Exception as exc:  # the provider could not be reached
            logger.error("search check provider error: %s", exc)
            raise HTTPException(status_code=503, detail="The check service is not reachable. Please try again in a moment.")
        if not ok:
            raise HTTPException(status_code=400, detail="The check did not pass. Please try again.")
    return {"pass": make_pass(SECRET, SEARCH_PASS_MINUTES), "expires_in": SEARCH_PASS_MINUTES * 60}
