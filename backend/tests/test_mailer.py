"""SMTP mailer (Oracle Email Delivery) and the Cloudflare client-address rule."""
import pytest
from fastapi.testclient import TestClient

from app import db, mailer, main, ratelimit

SMTP_ENV = {
    "SMTP_HOST": "smtp.email.example.oci.oraclecloud.com",
    "SMTP_PORT": "587",
    "SMTP_USER": "ocid1.user.oc1..example",
    "SMTP_PASSWORD": "not-a-real-password",
    "MAIL_FROM_EMAIL": "wattsplit@jugadu.tech",
    "MAIL_FROM_NAME": "wattSplit",
}


class FakeSMTP:
    """Records what the mailer does instead of talking to a server."""
    instances = []

    def __init__(self, host, port, timeout=None, context=None):
        self.host, self.port, self.timeout = host, port, timeout
        self.calls, self.sent = [], []
        FakeSMTP.instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.calls.append("quit")
        return False

    def starttls(self, context=None):
        self.calls.append("starttls")

    def login(self, user, password):
        self.calls.append(("login", user, password))

    def send_message(self, msg):
        self.calls.append("send")
        self.sent.append(msg)


@pytest.fixture
def smtp(monkeypatch):
    FakeSMTP.instances = []
    for k, v in SMTP_ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", FakeSMTP)
    return FakeSMTP


def test_sends_over_starttls_with_login(smtp):
    result = mailer.send_email("asha@example.com", "Hello", "plain text", html="<p>html</p>", category="Settle up")
    assert result == {"success": True}
    (server,) = smtp.instances
    assert (server.host, server.port) == (SMTP_ENV["SMTP_HOST"], 587)
    assert server.calls == ["starttls", ("login", SMTP_ENV["SMTP_USER"], SMTP_ENV["SMTP_PASSWORD"]), "send", "quit"]
    msg = server.sent[0]
    assert msg["From"] == "wattSplit <wattsplit@jugadu.tech>"
    assert msg["To"] == "asha@example.com"
    assert msg["Subject"] == "Hello"
    assert msg["X-Category"] == "Settle up"
    assert msg["Message-ID"].endswith("@jugadu.tech>")
    parts = {p.get_content_type(): p.get_content().strip() for p in msg.iter_parts()}
    assert parts == {"text/plain": "plain text", "text/html": "<p>html</p>"}


def test_port_465_uses_implicit_tls(smtp, monkeypatch):
    monkeypatch.setenv("SMTP_PORT", "465")
    mailer.send_email("a@example.com", "s", "t")
    (server,) = smtp.instances
    assert server.port == 465
    assert "starttls" not in server.calls


def test_text_only_message(smtp):
    mailer.send_email("a@example.com", "s", "just text")
    msg = smtp.instances[0].sent[0]
    assert msg.get_content_type() == "text/plain"


@pytest.mark.parametrize("missing", ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM_EMAIL"])
def test_missing_settings_raise_before_connecting(smtp, monkeypatch, missing):
    monkeypatch.delenv(missing)
    with pytest.raises(RuntimeError, match=missing):
        mailer.send_email("a@example.com", "s", "t")
    assert smtp.instances == []


def test_invite_email_reports_success_through_smtp(smtp):
    from datetime import datetime
    error = main._send_invite_email({"household": "Flat 4", "roommate": "Asha", "email": "asha@example.com",
                                     "code": "ABCDEFGHJK", "expires_at": datetime(2027, 1, 1), "link": None})
    assert error is None
    assert smtp.instances[0].sent[0]["To"] == "asha@example.com"


def test_unconfigured_smtp_gives_the_generic_invite_error(monkeypatch):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    from datetime import datetime
    error = main._send_invite_email({"household": "H", "roommate": "R", "email": "a@b.co", "code": "C",
                                     "expires_at": datetime(2027, 1, 1), "link": None})
    assert error == "The email service is unavailable right now"


# ---------------------------------------------------------------------------
# Client address behind Cloudflare
# ---------------------------------------------------------------------------
def lookups(client, headers, n):
    return [client.get("/api/invites/lookup/ABCDEFGHJK", headers=headers).status_code for _ in range(n)]


@pytest.fixture
def lookup_client(monkeypatch):
    monkeypatch.setattr(db, "lookup_invite", lambda code: (_ for _ in ()).throw(db.InviteError(404, "No invite")))
    return TestClient(main.app)


def test_behind_cloudflare_each_visitor_has_their_own_limit(lookup_client, monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    # Every request reaches the server from a Cloudflare address; the visitor is in CF-Connecting-IP.
    first = lookups(lookup_client, {"cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.41.128.1"}, 31)
    assert first[:30] == [404] * 30 and first[30] == 429
    other = lookups(lookup_client, {"cf-connecting-ip": "203.0.113.8", "x-forwarded-for": "198.41.128.1"}, 1)
    assert other == [404]


def test_cf_header_is_ignored_unless_trusted(lookup_client, monkeypatch):
    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    # Without the setting a client could rotate a fake header to dodge the limit; it must not work.
    codes = [lookup_client.get("/api/invites/lookup/ABCDEFGHJK",
                               headers={"cf-connecting-ip": f"203.0.113.{i}", "x-forwarded-for": "198.51.100.9"}).status_code
             for i in range(31)]
    assert codes[30] == 429


def test_client_ip_falls_back_when_header_missing(monkeypatch):
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")

    class Req:
        headers = {"x-forwarded-for": "10.0.0.1, 198.51.100.9"}
        client = None

    assert ratelimit.client_ip(Req()) == "198.51.100.9"
