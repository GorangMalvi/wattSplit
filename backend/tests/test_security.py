"""Regression tests for the December 2026 security audit findings."""
import time
import zipfile
from io import BytesIO
from uuid import UUID

import jwt
import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from pydantic import ValidationError

from app import auth, calc, db, export, main, meter_report, models

from .test_calc import MAY, MAY_READINGS, household

HID = UUID("00000000-0000-0000-0000-000000000001")
OTHER_USER = "00000000-0000-0000-0000-0000000000bb"


def as_member(monkeypatch, role="owner", user_id="test-user", roommate_id=1):
    member = main.Member(hid=HID, user_id=user_id, role=role, roommate_id=roommate_id)
    monkeypatch.setitem(main.app.dependency_overrides, main.current_member, lambda: member)
    return member


def signed_in(monkeypatch, sub="test-user", email="me@example.com"):
    monkeypatch.setitem(main.app.dependency_overrides, auth.current_claims, lambda: {"sub": sub, "email": email})


@pytest.fixture
def client():
    return TestClient(main.app)


# ---------------------------------------------------------------------------
# Non-finite and oversized numbers
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("bad", [float("inf"), float("-inf"), float("nan"), 1e12])
def test_payments_and_months_refuse_non_finite_or_huge_numbers(bad):
    with pytest.raises(ValidationError):
        models.RechargeCreate(date="2026-05-01", roommate_id=1, amount=bad)
    with pytest.raises(ValidationError):
        models.MonthCreate(month="2026-05", monthly_bill=bad)
    with pytest.raises(ValidationError):
        models.MonthUpdate(main_end_reading=bad)
    with pytest.raises(ValidationError):
        models.ReadingUpdate(current_reading=bad)
    with pytest.raises(ValidationError):
        models.SettlementCreate(from_roommate_id=1, to_roommate_id=2, amount=bad)


def test_json_infinity_in_a_request_is_rejected(client, monkeypatch):
    as_member(monkeypatch)
    response = client.post(
        "/api/recharges",
        content=b'{"date": "2026-05-01", "roommate_id": 1, "amount": Infinity}',
        headers={"content-type": "application/json", "x-household-id": str(HID)},
    )
    assert response.status_code == 422
    assert response.json()["detail"][0]["msg"]
    assert "input" not in response.json()["detail"][0]


def test_normal_values_still_pass():
    assert models.RechargeCreate(date="2026-05-01", roommate_id=1, amount=500).amount == 500
    month = models.MonthCreate(month="2026-05", monthly_bill=9628, main_start_reading=-12.5,
                               meter_opening_balance=-300)
    assert month.main_start_reading == -12.5
    assert models.ReadingUpdate(current_reading=28742).current_reading == 28742


def test_names_and_notes_have_length_limits():
    with pytest.raises(ValidationError):
        models.RoommateCreate(name="x" * (models.NAME_MAX + 1))
    with pytest.raises(ValidationError):
        models.LinkRoommate(name="x" * (models.NAME_MAX + 1))
    with pytest.raises(ValidationError):
        models.RechargeCreate(date="2026-05-01", roommate_id=1, amount=1, notes="x" * (models.NOTES_MAX + 1))
    with pytest.raises(ValidationError):
        models.MonthCreate(month="2026-05", monthly_bill=1, notes="x" * (models.NOTES_MAX + 1))
    assert models.RoommateCreate(name="x" * models.NAME_MAX).name


def test_stored_longer_notes_still_load():
    """Limits are on input only: rows saved before them must still be returned."""
    row = models.RechargeOut(id=1, month="2026-05", date="2026-05-01", roommate_id=1, amount=1, notes="x" * 5000)
    assert len(row.notes) == 5000


@pytest.mark.parametrize("bad", [float("inf"), float("nan"), -float("inf")])
def test_settle_up_finishes_even_with_a_bad_stored_balance(bad):
    balances = [{"roommate_id": 1, "name": "A", "balance": bad},
                {"roommate_id": 2, "name": "B", "balance": -100.0},
                {"roommate_id": 3, "name": "C", "balance": 100.0}]
    started = time.monotonic()
    result = calc.settle_up(balances)
    assert time.monotonic() - started < 1
    assert len(result["transfers"]) <= 2 * len(balances)


# ---------------------------------------------------------------------------
# Uploads
# ---------------------------------------------------------------------------
def report_xlsx(rows):
    wb = Workbook()
    for row in rows:
        wb.active.append(row)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


GOOD_REPORT = [
    ["S.No", "Month", "Flat", "Account"],
    [27485, 28742, 1257, 8000.0, 500.0, 10000.0],
    [0, 0, 872.0],
    [1, "2026-05", "A-101", "ACC1"],
    ["Total"],
]


def test_meter_report_still_parses_a_real_layout():
    (month,) = meter_report.parse(report_xlsx(GOOD_REPORT))
    assert month["month"] == "2026-05"
    assert month["units"] == 1257
    assert month["monthly_bill"] == 500 + 10000 - 872


def test_meter_report_refuses_a_zip_bomb():
    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("xl/huge.xml", b"\0" * (meter_report.MAX_UNPACKED_BYTES + 1))
    assert len(buf.getvalue()) < main.MAX_REPORT_BYTES
    with pytest.raises(meter_report.ReportError, match="too large"):
        meter_report.parse(buf.getvalue())


def test_meter_report_stops_at_the_row_cap():
    rows = [["S.No"]] + [[1, 2, 3, 4, 5, 6]] * (meter_report.MAX_ROWS + 5)
    with pytest.raises(meter_report.ReportError, match="too many rows"):
        meter_report.parse(report_xlsx(rows))


def test_meter_report_refuses_absurd_numbers():
    rows = [list(r) for r in GOOD_REPORT]
    rows[1][4] = 1e300
    with pytest.raises(meter_report.ReportError, match="too large"):
        meter_report.parse(report_xlsx(rows))


def test_meter_report_refuses_garbage():
    with pytest.raises(meter_report.ReportError):
        meter_report.parse(b"not a zip")


def test_upload_over_the_limit_is_refused_without_reading_it_all(client, monkeypatch):
    as_member(monkeypatch)
    monkeypatch.setattr(meter_report, "parse", lambda content: pytest.fail("parsed an oversized upload"))
    sent = []

    def chunks():  # no Content-Length: the server has to count as it reads
        for _ in range(100):
            sent.append(1)
            yield b"\0" * (64 * 1024)

    response = client.post("/api/meter-report", content=chunks(), headers={"x-household-id": str(HID)})
    assert response.status_code == 413
    declared = client.post("/api/meter-report", content=b"x",
                           headers={"x-household-id": str(HID), "content-length": str(50 * 1024 * 1024)})
    assert declared.status_code == 413


# ---------------------------------------------------------------------------
# Excel export
# ---------------------------------------------------------------------------
def test_export_keeps_formula_like_names_as_text():
    data = household(MAY, MAY_READINGS)
    data.months.loc[data.months.index[0], "notes"] = '=HYPERLINK("http://evil.example","x")'
    data.recharge_rows = [{"id": 1, "date": "2026-05-02", "roommate_id": 1, "amount": 10.0,
                           "notes": "=1+1", "meter": "main", "month": "2026-05",
                           "roommate": "=cmd|' /C calc'!A0"}]
    wb = load_workbook(BytesIO(export.generate_month_report("2026-05", data)))
    cells = [c for ws in wb.worksheets for row in ws.iter_rows() for c in row]
    assert not [c.coordinate for c in cells if c.data_type == "f"]
    assert any(isinstance(c.value, str) and c.value.startswith("=HYPERLINK") for c in cells)


# ---------------------------------------------------------------------------
# Tokens
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("error", [RecursionError(), ValueError("x"), TypeError("x"), KeyError("x"),
                                   jwt.InvalidTokenError("secret detail")])
def test_bad_tokens_get_a_plain_401(client, monkeypatch, error):
    def boom(token):
        raise error

    monkeypatch.setattr(auth, "verify_token", boom)
    response = client.get("/api/account", headers={"authorization": "Bearer abc"})
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid session"


def test_token_without_a_subject_is_refused(client, monkeypatch):
    monkeypatch.setattr(auth, "verify_token", lambda token: {"aud": "authenticated"})
    assert client.get("/api/account", headers={"authorization": "Bearer abc"}).status_code == 401


def test_garbage_token_is_a_401_not_a_500(client):
    response = client.get("/api/account", headers={"authorization": "Bearer not.a.jwt"})
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid session"


# ---------------------------------------------------------------------------
# Invites and joining
# ---------------------------------------------------------------------------
def test_invite_lookup_masks_the_email(client, monkeypatch):
    monkeypatch.setattr(db, "lookup_invite", lambda code: {
        "household": "Flat 4", "roommate": "Asha", "email": "asha.k@example.com"})
    body = client.get("/api/invites/lookup/ABCDEFGHJK").json()
    assert body["email"] == "as****@example.com"
    assert "asha.k" not in str(body)


def test_invite_lookup_is_rate_limited_per_address(client, monkeypatch):
    monkeypatch.setattr(db, "lookup_invite", lambda code: (_ for _ in ()).throw(db.InviteError(404, "No invite")))
    codes = [client.get("/api/invites/lookup/ABCDEFGHJK", headers={"x-forwarded-for": "1.2.3.4"}).status_code
             for _ in range(40)]
    assert codes[:30] == [404] * 30
    assert set(codes[30:]) == {429}
    other = client.get("/api/invites/lookup/ABCDEFGHJK", headers={"x-forwarded-for": "1.2.3.4, 5.6.7.8"})
    assert other.status_code == 404  # the proxy-appended last address is what counts


def test_join_guessing_is_rate_limited(client, monkeypatch):
    signed_in(monkeypatch)
    monkeypatch.setattr(db, "join_household", lambda user, code: None)
    monkeypatch.setattr(db, "accept_invite", lambda *a: (_ for _ in ()).throw(db.InviteError(404, "No invite")))
    codes = [client.post("/api/households/join", json={"invite_code": f"CODE{i:04d}"}).status_code
             for i in range(12)]
    assert codes[:10] == [404] * 10
    assert codes[10:] == [429, 429]
    # Accepting a personal invite shares the same budget.
    assert client.post("/api/invites/accept", json={"code": "ABCDEFGHJK"}).status_code == 429


def test_invite_emails_are_capped_per_owner(client, monkeypatch):
    as_member(monkeypatch)
    monkeypatch.setattr(db, "get_roommate", lambda hid, rid: {"id": rid, "name": "Asha", "linked": False})
    monkeypatch.setattr(db, "user_email", lambda uid: "owner@example.com")
    sent = []
    monkeypatch.setattr(main, "_send_invite_email", lambda invite: sent.append(invite) or None)
    from datetime import datetime, timezone
    monkeypatch.setattr(db, "create_invite", lambda hid, rid, email, by: {
        "id": 1, "roommate_id": rid, "roommate": "Asha", "email": email, "code": "ABCDEFGHJK",
        "expires_at": datetime(2027, 1, 1, tzinfo=timezone.utc), "household": "Flat"})
    codes = [client.post("/api/roommates/2/invite", json={"email": f"p{i}@example.com"},
                         headers={"x-household-id": str(HID)}).status_code for i in range(22)]
    assert codes[:20] == [200] * 20 and codes[20:] == [429, 429]
    assert len(sent) == 20


def test_household_creation_is_capped(client, monkeypatch):
    signed_in(monkeypatch)
    monkeypatch.setattr(db, "create_household", lambda user, name: {
        "id": HID, "name": name, "invite_code": "ABCDEFGH", "role": "owner"})
    codes = [client.post("/api/households", json={"name": f"Flat {i}"}).status_code for i in range(11)]
    assert codes[:10] == [201] * 10 and codes[10] == 429


def test_mail_errors_are_not_passed_to_the_client(monkeypatch):
    def fail(*a, **k):
        raise RuntimeError("401 Unauthorized: token abc123 for account 99")

    monkeypatch.setattr(main.mailer, "send_email", fail)
    from datetime import datetime
    error = main._send_invite_email({"household": "H", "roommate": "R", "email": "a@b.co", "code": "C",
                                     "expires_at": datetime(2027, 1, 1), "link": None})
    assert error == "The email service is unavailable right now"


# ---------------------------------------------------------------------------
# Members and the join code
# ---------------------------------------------------------------------------
def test_owner_lists_and_removes_members(client, monkeypatch):
    as_member(monkeypatch)
    from datetime import datetime, timezone
    monkeypatch.setattr(db, "list_members", lambda hid: [
        {"user_id": OTHER_USER, "role": "member", "email": "jo***@example.com", "roommate_id": 2,
         "roommate": "Jo", "joined_at": datetime(2026, 5, 1, tzinfo=timezone.utc)}])
    removed = []
    monkeypatch.setattr(db, "remove_member", lambda hid, uid: removed.append((hid, uid)) or True)
    headers = {"x-household-id": str(HID)}
    assert client.get("/api/household/members", headers=headers).json()[0]["email"] == "jo***@example.com"
    assert client.delete(f"/api/household/members/{OTHER_USER}", headers=headers).status_code == 204
    assert removed == [(HID, OTHER_USER)]


def test_members_cannot_list_or_remove_others(client, monkeypatch):
    as_member(monkeypatch, role="member")
    monkeypatch.setattr(db, "remove_member", lambda hid, uid: pytest.fail("a member removed someone"))
    headers = {"x-household-id": str(HID)}
    assert client.get("/api/household/members", headers=headers).status_code == 403
    assert client.delete(f"/api/household/members/{OTHER_USER}", headers=headers).status_code == 403
    assert client.post("/api/household/join-code", headers=headers).status_code == 403


def test_owner_cannot_be_removed(client, monkeypatch):
    as_member(monkeypatch)

    def refuse(hid, uid):
        raise db.AccountError(409, "The owner can't be removed.")

    monkeypatch.setattr(db, "remove_member", refuse)
    response = client.delete(f"/api/household/members/{OTHER_USER}", headers={"x-household-id": str(HID)})
    assert response.status_code == 409


def test_member_can_leave_but_owner_cannot(client, monkeypatch):
    left = []
    monkeypatch.setattr(db, "remove_member", lambda hid, uid: left.append(uid) or True)
    headers = {"x-household-id": str(HID)}
    as_member(monkeypatch, role="member", user_id=OTHER_USER)
    assert client.delete("/api/household/membership", headers=headers).status_code == 204
    assert left == [OTHER_USER]
    as_member(monkeypatch, role="owner")
    assert client.delete("/api/household/membership", headers=headers).status_code == 409


def test_owner_gets_a_new_join_code(client, monkeypatch):
    as_member(monkeypatch)
    monkeypatch.setattr(db, "new_join_code", lambda hid: "NEWCODE2")
    response = client.post("/api/household/join-code", headers={"x-household-id": str(HID)})
    assert response.json() == {"invite_code": "NEWCODE2"}


# ---------------------------------------------------------------------------
# Server surface
# ---------------------------------------------------------------------------
def test_api_docs_are_off_by_default(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_dev_server_origin_is_not_allowed_cross_origin(client):
    response = client.options("/api/health", headers={
        "origin": "http://localhost:5173", "access-control-request-method": "GET"})
    assert "access-control-allow-origin" not in response.headers
    app_origin = client.options("/api/health", headers={
        "origin": "https://localhost", "access-control-request-method": "GET"})
    assert app_origin.headers.get("access-control-allow-origin") == "https://localhost"
