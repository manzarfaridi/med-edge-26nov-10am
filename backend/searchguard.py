# Search protection ("I'm not a robot"): a small proof-of-work check that needs no outside service, plus signed
# short-lived "search passes". Pure functions (no database, no web framework), so they are easy to test.
#
# How it works: the server gives the browser a signed challenge (random nonce + difficulty). The browser must find a
# number N so that SHA-256("nonce:N") starts with `bits` zero bits. That takes a person's browser a fraction of a second,
# but makes bulk scraping and password-guessing style automation expensive. A correct answer earns a signed pass that
# the browser sends with each search for the next few minutes. Each challenge can be used once.
import hashlib
import hmac
import os
import time
from typing import Optional

MIN_BITS, MAX_BITS = 8, 24
CHALLENGE_TTL_SECONDS = 90


def _sign(secret: str, message: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()[:40]


def leading_zero_bits(digest: bytes) -> int:
    bits = 0
    for byte in digest:
        if byte == 0:
            bits += 8
            continue
        bits += 8 - byte.bit_length()
        break
    return bits


def make_challenge(secret: str, bits: int, now: Optional[float] = None) -> dict:
    now = time.time() if now is None else now
    bits = max(MIN_BITS, min(MAX_BITS, int(bits)))
    nonce, exp = os.urandom(12).hex(), int(now + CHALLENGE_TTL_SECONDS)
    return {"nonce": nonce, "bits": bits, "exp": exp, "sig": _sign(secret, f"c|{nonce}|{bits}|{exp}")}


class UsedChallenges:
    """Remembers challenges that were already answered, so one answer cannot be reused. Bounded and self-cleaning."""

    def __init__(self, limit: int = 50000):
        self._seen: dict[str, int] = {}
        self._limit = limit

    def take(self, nonce: str, exp: int, now: float) -> bool:
        """True the first time a nonce is seen, False after."""
        if len(self._seen) > self._limit:
            self._seen = {k: v for k, v in self._seen.items() if v > now}
        if nonce in self._seen:
            return False
        self._seen[nonce] = exp
        return True


def check_solution(secret: str, challenge: object, answer: object, now: Optional[float] = None) -> str:
    """Returns "" if the answer is right, else a short reason (for logs; the user only sees a generic message)."""
    now = time.time() if now is None else now
    if not isinstance(challenge, dict) or not isinstance(answer, str):
        return "malformed"
    try:
        nonce, bits, exp, sig = str(challenge["nonce"]), int(challenge["bits"]), int(challenge["exp"]), str(challenge["sig"])
    except (KeyError, TypeError, ValueError):
        return "malformed"
    if not (MIN_BITS <= bits <= MAX_BITS) or len(nonce) != 24:
        return "malformed"
    if not hmac.compare_digest(sig, _sign(secret, f"c|{nonce}|{bits}|{exp}")):
        return "forged"
    if exp < now:
        return "expired"
    if not answer.isdigit() or len(answer) > 12:
        return "malformed"
    if leading_zero_bits(hashlib.sha256(f"{nonce}:{answer}".encode()).digest()) < bits:
        return "wrong"
    return ""


def make_pass(secret: str, minutes: int, now: Optional[float] = None) -> str:
    now = time.time() if now is None else now
    exp, rand = int(now + minutes * 60), os.urandom(6).hex()
    return f"{exp}.{rand}.{_sign(secret, f'p|{exp}|{rand}')}"


def check_pass(secret: str, token: object, now: Optional[float] = None) -> bool:
    now = time.time() if now is None else now
    if not isinstance(token, str) or token.count(".") != 2 or len(token) > 120:
        return False
    exp, rand, sig = token.split(".")
    if not exp.isdigit() or not hmac.compare_digest(sig, _sign(secret, f"p|{exp}|{rand}")):
        return False
    return int(exp) >= now


def solve(challenge: dict, limit: int = 5_000_000) -> Optional[str]:
    """What the browser does (used by tests and tools): find an answer by brute force."""
    for n in range(limit):
        if leading_zero_bits(hashlib.sha256(f"{challenge['nonce']}:{n}".encode()).digest()) >= challenge["bits"]:
            return str(n)
    return None
