"""
Transactional email over SMTP (Oracle Email Delivery, or any SMTP provider).

Sign-in codes are sent by Supabase Auth itself through the same SMTP account
(see setup_auth_email.py); use ``send_email`` for any email the app sends directly.

Settings (environment):
    SMTP_HOST, SMTP_PORT (587 = STARTTLS, 465 = TLS), SMTP_USER, SMTP_PASSWORD,
    MAIL_FROM_EMAIL (an approved sender), MAIL_FROM_NAME

Check the setup with a test email:
    python -m app.mailer you@example.com
"""
from __future__ import annotations

import os
import smtplib
import ssl
import sys
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from typing import Optional

TIMEOUT_SECONDS = 20


def _required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} is not set")
    return value


def _message(to: str, subject: str, text: str, html: Optional[str], category: str) -> EmailMessage:
    sender = _required("MAIL_FROM_EMAIL")
    msg = EmailMessage()
    msg["From"] = formataddr((os.environ.get("MAIL_FROM_NAME", "wattSplit"), sender))
    msg["To"] = to
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid(domain=sender.rpartition("@")[2] or None)
    msg["X-Category"] = category
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    return msg


def send_email(to: str, subject: str, text: str, html: Optional[str] = None,
               category: str = "wattSplit") -> dict:
    """Send one email; returns ``{"success": True}`` or raises (smtplib/OSError/RuntimeError)."""
    msg = _message(to, subject, text, html, category)
    host = _required("SMTP_HOST")
    port = int(os.environ.get("SMTP_PORT", "587") or 587)
    user, password = _required("SMTP_USER"), _required("SMTP_PASSWORD")
    context = ssl.create_default_context()
    if port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=TIMEOUT_SECONDS, context=context)
    else:
        server = smtplib.SMTP(host, port, timeout=TIMEOUT_SECONDS)
    with server:
        if port != 465:
            server.starttls(context=context)
        server.login(user, password)
        server.send_message(msg)
    return {"success": True}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python -m app.mailer you@example.com")
    send_email(
        to=sys.argv[1],
        subject="wattSplit test email",
        text="SMTP is set up for wattSplit.",
        category="Integration Test",
    )
    print("Sent.")
