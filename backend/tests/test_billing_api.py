from datetime import date
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app import db, main
from .test_calc import MAY, MAY_READINGS, household
from .test_settlements import settlement


HOUSEHOLD_ID = UUID("00000000-0000-0000-0000-000000000001")


@pytest.fixture
def billing_client(monkeypatch):
    member = main.Member(hid=HOUSEHOLD_ID, user_id="test-user", role="owner", roommate_id=1)
    monkeypatch.setitem(main.app.dependency_overrides, main.current_member, lambda: member)
    data = household(MAY, MAY_READINGS)
    data.settlement_rows = [settlement(notes="", emailed=False, payer_user_id=member.user_id)]
    data.logins = {(1, member.user_id), (2, "user-b")}
    monkeypatch.setattr(db, "HouseholdData", lambda hid: data)
    return TestClient(main.app), data


def test_month_split_can_skip_running_balances(billing_client):
    client, _ = billing_client
    full = client.get("/api/calculate/2026-05").json()
    light = client.get("/api/calculate/2026-05", params={"include_running": "false"}).json()
    assert full["running_balances"]
    assert light == {**full, "running_balances": []}


def test_settlement_plan_includes_history(billing_client):
    client, _ = billing_client
    response = client.get("/api/settle-up")
    assert response.status_code == 200
    balances = client.get("/api/history").json()
    assert balances
    assert response.json()["balances"] == balances
    pending = response.json()["settlements"][0]
    assert pending["status"] == "verifying"
    assert pending["actions"] == ["cancel"]
    plan_only = client.get("/api/settle-up", params={"include_balances": "false"}).json()
    assert plan_only == {**response.json(), "balances": []}


def test_personal_payments_paginate_same_date_without_exposing_household_rows(billing_client, monkeypatch):
    client, data = billing_client
    payments = [
        {"id": number, "date": "2026-05-16", "roommate_id": rid,
         "amount": 100.0 if number == 1 else 10.0, "notes": "", "meter": "main"}
        for number, rid in [(1, 1), (2, 1), (3, 1), (4, 2)]
    ]
    data.recharge_rows = payments
    calls = []

    def get_page(hid, rid, limit, before_date, before_id):
        calls.append((hid, rid, limit, before_date, before_id))
        return [payments[0]]

    monkeypatch.setattr(db, "roommate_recharge_page", get_page)
    response = client.get("/api/me/dashboard", params={"payment_limit": 2})
    assert response.status_code == 200
    recent = response.json()
    assert [row["id"] for row in recent["recharges"]] == [3, 2]
    assert recent["biggest_payment"] == 100
    assert recent["next_payment_cursor"] == {"date": "2026-05-16", "id": 2}
    older = client.get("/api/me/recharges", params={"before_date": "2026-05-16", "before_id": 2})
    assert older.status_code == 200
    assert [row["id"] for row in older.json()["rows"]] == [1]
    assert older.json()["next_cursor"] is None
    assert calls == [(HOUSEHOLD_ID, 1, 26, date(2026, 5, 16), 2)]
    all_payments = client.get("/api/me/dashboard").json()["recharges"]
    assert [row["id"] for row in all_payments] == [1, 2, 3]


def test_month_filter_uses_a_date_range_and_rejects_invalid_months(billing_client, monkeypatch):
    client, _ = billing_client
    queries = []
    monkeypatch.setattr(db, "_fetch", lambda query, params: queries.append((query, params)) or [])
    assert client.get("/api/recharges", params={"month": "2026-13"}).status_code == 422
    assert client.get("/api/recharges", params={"month": "2026-12"}).json() == []
    query, params = queries.pop()
    assert "r.date >= %s" in query
    assert "r.date < (%s::date + interval '1 month')" in query
    assert params == (HOUSEHOLD_ID, date(2026, 12, 1), date(2026, 12, 1))


def test_invite_list_uses_only_configured_public_url(billing_client, monkeypatch):
    client, _ = billing_client
    monkeypatch.delenv("APP_URL", raising=False)
    monkeypatch.setattr(db, "list_invites", lambda _: [{
        "id": 1, "roommate_id": 1, "roommate": "A", "email": "a@example.com",
        "code": "ABCD1234", "expires_at": "2026-12-31T00:00:00Z",
    }])
    headers = {"Origin": "https://example.invalid"}
    assert client.get("/api/invites", headers=headers).json()[0]["link"] is None
    monkeypatch.setenv("APP_URL", "https://wattsplit.example/")
    assert client.get("/api/invites", headers=headers).json()[0]["link"] == (
        "https://wattsplit.example/?invite=ABCD1234"
    )
