# KYC WhatsApp alerts: one-click wa.me deep links (always) + optional automatic send via the WhatsApp Cloud API
# when WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID are set in backend/.env.
import asyncio
import logging
import re
from urllib.parse import quote

import httpx

from config import WHATSAPP_CLOUD_TOKEN, WHATSAPP_PHONE_NUMBER_ID

logger = logging.getLogger("med-edge")


def wa_digits(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    return f"91{digits}" if len(digits) == 10 else digits


def wa_link(phone: str, text: str) -> str:
    digits = wa_digits(phone)
    return f"https://wa.me/{digits}?text={quote(text)}" if digits else ""


def kyc_message(status: str, name: str, proof: str = "", remarks: str = "", site: str = "") -> str:
    if status == "verified":
        return f"Hello {name},\nYour Med-Edge KYC ({proof or 'document'}) is *VERIFIED*.\nYou can now unlock Med-Edge Pro: {site}/pricing"
    if status == "rejected":
        return (f"Hello {name},\nYour Med-Edge KYC ({proof or 'document'}) was *NOT APPROVED*.\nReason: {remarks or '-'}\n"
                f"Please resubmit from your account: {site}/account")
    return f"Hello {name},\nWe have received your Med-Edge KYC ({proof or 'document'}). It is *UNDER REVIEW*; we will update you shortly."


def submitted_message(name: str, firm: str, phone: str, proof: str) -> str:
    """Buyer -> Med-Edge: 'I have submitted my KYC'."""
    return f"Hello Med-Edge,\nI have submitted my KYC ({proof}).\nName: {name}\nFirm: {firm}\nPhone: {phone}\nPlease review it."


async def _cloud_send(phone: str, text: str) -> None:
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            res = await client.post(f"https://graph.facebook.com/v21.0/{WHATSAPP_PHONE_NUMBER_ID}/messages",
                                    headers={"Authorization": f"Bearer {WHATSAPP_CLOUD_TOKEN}"},
                                    json={"messaging_product": "whatsapp", "to": wa_digits(phone), "type": "text",
                                          "text": {"body": text}})
        if res.status_code >= 400:
            logger.warning("WhatsApp Cloud API send failed: %s %s", res.status_code, res.text[:200])
    except httpx.HTTPError as exc:
        logger.warning("WhatsApp Cloud API error: %s", exc)


def cloud_enabled() -> bool:
    return bool(WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID)


def send_whatsapp_background(phone: str, text: str) -> None:
    """Fire-and-forget automatic alert; does nothing unless the Cloud API is configured."""
    if cloud_enabled() and wa_digits(phone):
        asyncio.get_running_loop().create_task(_cloud_send(phone, text))
