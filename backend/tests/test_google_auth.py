# Unit tests for the Google token checks (pure logic; the signature check itself is done by google-auth).
import sys
import types
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# stub the web framework + config so this runs without them installed
fastapi = types.ModuleType("fastapi")


class HTTPException(Exception):
    def __init__(self, status_code, detail=""):
        self.status_code, self.detail = status_code, detail


fastapi.HTTPException = HTTPException
conc = types.ModuleType("fastapi.concurrency")
conc.run_in_threadpool = lambda fn, *a: fn(*a)
_STUBS = {"fastapi": fastapi, "fastapi.concurrency": conc}
_saved = {k: sys.modules.get(k) for k in [*_STUBS, "config"]}
sys.modules.update(_STUBS)
cfg = types.ModuleType("config")
cfg.GOOGLE_CLIENT_ID = ""
sys.modules["config"] = cfg

import google_auth  # noqa: E402

for _k, _v in _saved.items():  # do not leak the stubs into other test files
    if _v is None:
        sys.modules.pop(_k, None)
    else:
        sys.modules[_k] = _v

GOOD = {"iss": "https://accounts.google.com", "email": "Dr.Asha@Gmail.com", "email_verified": True, "name": "Dr Asha", "sub": "123"}


def test_good_claims_become_a_lowercase_identity():
    assert google_auth.claims_to_identity(GOOD) == {"email": "dr.asha@gmail.com", "name": "Dr Asha", "sub": "123"}


@pytest.mark.parametrize("bad", [{**GOOD, "email_verified": False}, {**GOOD, "email_verified": "true"}, {**GOOD, "email": ""},
                                 {**GOOD, "iss": "https://evil.example"}])
def test_unverified_or_foreign_tokens_are_refused(bad):
    with pytest.raises(HTTPException) as e:
        google_auth.claims_to_identity(bad)
    assert e.value.status_code == 401


def test_missing_client_id_is_a_clear_503():
    import asyncio
    with pytest.raises(HTTPException) as e:
        asyncio.run(google_auth.verify_google_credential("x" * 30))
    assert e.value.status_code == 503
