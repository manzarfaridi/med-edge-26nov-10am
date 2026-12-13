# Sends the login OTP by SMS through the provider set in backend/.env (fast2sms | msg91 | twilio).
# With no gateway configured and OTP_DEV_MODE=1, nothing is sent: the OTP is logged (and returned to the sign-in window).
import logging

import httpx
from fastapi import HTTPException

from config import SMS_API_KEY, SMS_DLT_TEMPLATE_ID, SMS_PROVIDER, SMS_SENDER_ID

logger = logging.getLogger("med-edge")
TIMEOUT = httpx.Timeout(10.0)


def otp_text(code: str) -> str:
    return f"{code} is your Med-Edge login OTP. It is valid for 5 minutes. Do not share it with anyone."


async def _fast2sms(client: httpx.AsyncClient, phone10: str, code: str) -> httpx.Response:
    if SMS_SENDER_ID and SMS_DLT_TEMPLATE_ID:  # DLT route: registered sender id + template, OTP passed as the variable
        payload = {"route": "dlt", "sender_id": SMS_SENDER_ID, "message": SMS_DLT_TEMPLATE_ID,
                   "variables_values": code, "numbers": phone10, "flash": 0}
    else:  # Fast2SMS built-in OTP route
        payload = {"route": "otp", "variables_values": code, "numbers": phone10}
    return await client.post("https://www.fast2sms.com/dev/bulkV2", json=payload, headers={"authorization": SMS_API_KEY})


async def _msg91(client: httpx.AsyncClient, phone10: str, code: str) -> httpx.Response:
    params = {"template_id": SMS_DLT_TEMPLATE_ID, "mobile": f"91{phone10}", "otp": code}
    return await client.post("https://control.msg91.com/api/v5/otp", params=params,
                             headers={"authkey": SMS_API_KEY, "Content-Type": "application/json"})


async def _twilio(client: httpx.AsyncClient, phone10: str, code: str) -> httpx.Response:
    sid, _, token = SMS_API_KEY.partition(":")
    return await client.post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json", auth=(sid, token),
                             data={"From": SMS_SENDER_ID, "To": f"+91{phone10}", "Body": otp_text(code)})


PROVIDERS = {"fast2sms": _fast2sms, "msg91": _msg91, "twilio": _twilio}


async def send_otp_sms(phone10: str, code: str) -> None:
    send = PROVIDERS.get(SMS_PROVIDER)
    if not send:
        raise HTTPException(status_code=503, detail="SMS login is not set up yet. Please continue with Google.")
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            res = await send(client, phone10, code)
        if res.status_code >= 400:
            logger.error("SMS provider %s failed: %s %s", SMS_PROVIDER, res.status_code, res.text[:300])
            raise HTTPException(status_code=502, detail="Could not send the OTP SMS. Please try again.")
    except httpx.HTTPError as exc:
        logger.error("SMS provider %s error: %s", SMS_PROVIDER, exc)
        raise HTTPException(status_code=502, detail="Could not send the OTP SMS. Please try again.")
