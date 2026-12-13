"""
FastAPI backend for the electricity bill splitter.

Every data route needs a Supabase access token (``Authorization: Bearer``)
and an ``X-Household-Id`` header naming a household the user belongs to.

Any member can read the household. The owner can change anything; other
members can only change the readings and payments of the roommate their
login is linked to (see ``/api/me``).
"""
from __future__ import annotations

import html
import logging
import os
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Annotated, List, Optional
from uuid import UUID

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Path, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from . import calc, db, dev_login, export, mailer, meter_report, ratelimit, settlement_mail, settlements, voice
from .auth import current_claims, current_user_id
from .models import (
    AccountOut,
    OwnerChange,
    Dashboard,
    HouseholdCreate,
    HouseholdJoin,
    HouseholdOut,
    InviteAccept,
    InviteCreate,
    InviteLookup,
    InviteOut,
    InviteSent,
    JoinCodeOut,
    MemberOut,
    LinkRoommate,
    MeOut,
    MeterReportResult,
    MonthCalculation,
    MonthCreate,
    MonthDetail,
    MonthOut,
    MonthUpdate,
    PaymentPage,
    ReadingUpdate,
    RechargeCreate,
    RechargeOut,
    RechargeUpdate,
    RoommateCreate,
    RoommateOut,
    RunningBalance,
    SettlementCreate,
    SettlementOut,
    SettlementResponse,
    SettleUp,
    VoicePaymentDraft,
    DevLogin,
    DevLoginStatus,
    DevLoginToken,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.open_pool()
    reminders = settlement_mail.start_reminders()
    yield
    if reminders:
        reminders.set()
    db.close_pool()


# The interactive API docs list every route; only serve them where API_DOCS=1 (local development).
_DOCS = os.environ.get("API_DOCS", "").strip().lower() in ("1", "true", "yes")
app = FastAPI(
    title="Electricity Bill Splitter",
    lifespan=lifespan,
    docs_url="/docs" if _DOCS else None,
    redoc_url="/redoc" if _DOCS else None,
    openapi_url="/openapi.json" if _DOCS else None,
)

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """
    422 without echoing the rejected input: it can be huge, private, or not
    even valid JSON (Infinity), which would turn the 422 into a 500.
    """
    errors = [{"type": e.get("type"), "loc": list(e.get("loc", ())), "msg": e.get("msg")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


# CORS for the Android app (Capacitor serves it from https://localhost). The
# Vite dev server proxies /api, so it needs no entry. Extra origins (the web
# app's domain): comma-separated CORS_ORIGINS.
CORS_ORIGINS = ["https://localhost"] + [
    o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

log = logging.getLogger("uvicorn.error")

MonthParam = Annotated[str, Path(pattern=r"^\d{4}-\d{2}$")]
UserId = Annotated[str, Depends(current_user_id)]


@dataclass(frozen=True)
class Member:
    hid: UUID
    user_id: str
    role: str
    roommate_id: Optional[int]  # the roommate this login is linked to

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"


def current_member(user_id: UserId, x_household_id: UUID = Header(...)) -> Member:
    """FastAPI dependency: the user's membership of the household in X-Household-Id."""
    membership = db.get_membership(user_id, x_household_id)
    if membership is None:
        raise HTTPException(status_code=403, detail="You are not a member of this household")
    return Member(x_household_id, user_id, membership["role"], membership["roommate_id"])


CurrentMember = Annotated[Member, Depends(current_member)]


def current_household(member: CurrentMember) -> UUID:
    return member.hid


def owned_household(member: CurrentMember) -> UUID:
    """Like current_household, but only for the household owner."""
    if not member.is_owner:
        raise HTTPException(status_code=403, detail="Only the household owner can change this")
    return member.hid


HouseholdId = Annotated[UUID, Depends(current_household)]
OwnedHouseholdId = Annotated[UUID, Depends(owned_household)]


def _recharge_out(row: dict) -> dict:
    return {
        "id": row["id"],
        "date": row["date"],
        "roommate_id": row["roommate_id"],
        "amount": row["amount"],
        "notes": row["notes"],
        "meter": row.get("meter") or "main",
        "month": row["date"][:7],
    }


def _require_roommate(hid: UUID, roommate_id: int) -> None:
    if db.get_roommate(hid, roommate_id) is None:
        raise HTTPException(status_code=404, detail="Roommate not found")


def _require_editable_roommate(member: Member, roommate_id: int) -> None:
    """The owner may edit any roommate's readings/payments, others only their own."""
    if member.is_owner:
        _require_roommate(member.hid, roommate_id)
    elif member.roommate_id != roommate_id:
        raise HTTPException(status_code=403, detail="You can only change your own readings and payments")


@app.get("/api/health")
def health():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Local development sign-in (code 123456, no email). Off on servers: see dev_login.py
# ---------------------------------------------------------------------------
@app.get("/api/dev/login", response_model=DevLoginStatus)
def dev_login_status():
    return {"enabled": dev_login.enabled(), "code": dev_login.DEV_LOGIN_CODE if dev_login.enabled() else None}


@app.post("/api/dev/login", response_model=DevLoginToken)
def dev_login_token(payload: DevLogin):
    try:
        return dev_login.sign_in_token(payload.email, payload.code)
    except dev_login.DevLoginError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))


# ---------------------------------------------------------------------------
# Households
# ---------------------------------------------------------------------------
@app.get("/api/households", response_model=List[HouseholdOut])
def list_households(user_id: UserId):
    return db.list_households(user_id)


@app.post("/api/households", response_model=HouseholdOut, status_code=201)
def create_household(payload: HouseholdCreate, user_id: UserId):
    ratelimit.check(ratelimit.household_creates, user_id, "You've created a lot of households today. Try again tomorrow.")
    return db.create_household(user_id, payload.name)


@app.get("/api/household/members", response_model=List[MemberOut])
def list_members(hid: OwnedHouseholdId):
    """Owner: everyone who has joined the household (emails masked)."""
    return db.list_members(hid)


@app.delete("/api/household/members/{user_id}", status_code=204)
def remove_member(user_id: UUID, member: CurrentMember):
    """Owner: take someone out of the household. Their roommate and its history stay, unlinked."""
    if not member.is_owner:
        raise HTTPException(status_code=403, detail="Only the household owner can remove members")
    try:
        removed = db.remove_member(member.hid, str(user_id))
    except db.AccountError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    if not removed:
        raise HTTPException(status_code=404, detail="Not a member of this household")
    return None


@app.delete("/api/household/membership", status_code=204)
def leave_household(member: CurrentMember):
    """Leave the household yourself. The owner hands it over (or deletes it) instead."""
    if member.is_owner:
        raise HTTPException(status_code=409, detail="You own this household. Make someone else the owner first, or delete it.")
    try:
        db.remove_member(member.hid, member.user_id)
    except db.AccountError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    return None


@app.post("/api/household/join-code", response_model=JoinCodeOut)
def new_join_code(hid: OwnedHouseholdId):
    """Owner: replace the household's join code (e.g. after it was shared too widely)."""
    ratelimit.check(ratelimit.join_code_changes, str(hid))
    return {"invite_code": db.new_join_code(hid)}


@app.delete("/api/household", status_code=204)
def delete_household(hid: OwnedHouseholdId, confirm_name: str = Query(..., description="The household's name, typed to confirm")):
    """Owner: delete the household in X-Household-Id and everything in it."""
    household = db.get_household(hid)
    if household is None:
        raise HTTPException(status_code=404, detail="Household not found")
    if confirm_name.strip() != household["name"].strip():
        raise HTTPException(status_code=422, detail="Type the household's name exactly to delete it")
    db.delete_household(hid)
    return None


@app.post("/api/household/owner")
def make_owner(payload: OwnerChange, member: CurrentMember):
    """Owner: hand the household over to a member; you become a member."""
    if not member.is_owner:
        raise HTTPException(status_code=403, detail="Only the household owner can do this")
    try:
        return {"owner": db.make_owner(member.hid, member.user_id, payload.roommate_id)}
    except db.AccountError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))


# ---------------------------------------------------------------------------
# The account itself (not one household)
# ---------------------------------------------------------------------------
@app.get("/api/account", response_model=AccountOut)
def account(claims: Annotated[dict, Depends(current_claims)]):
    return {"email": claims.get("email"), "households": db.account_households(claims["sub"])}


@app.delete("/api/account", status_code=204)
def delete_account(claims: Annotated[dict, Depends(current_claims)],
                   confirm: str = Query(..., description="DELETE, typed to confirm")):
    """Delete the signed-in account (see db.delete_account for what goes and what stays)."""
    if confirm.strip() != "DELETE":
        raise HTTPException(status_code=422, detail="Type DELETE to confirm")
    try:
        db.delete_account(claims["sub"], claims.get("email"))
    except db.AccountError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    return None


@app.post("/api/households/join", response_model=HouseholdOut)
def join_household(payload: HouseholdJoin, claims: Annotated[dict, Depends(current_claims)]):
    """Join with the household's code, or with a personal invite code."""
    ratelimit.check(ratelimit.join_attempts, claims["sub"])
    household = db.join_household(claims["sub"], payload.invite_code)
    if household is not None:
        return household
    try:
        return db.accept_invite(payload.invite_code, claims["sub"], claims.get("email"))
    except db.InviteError as exc:
        if exc.status == 404:
            raise HTTPException(status_code=404, detail="No household or invite with that code")
        raise HTTPException(status_code=exc.status, detail=str(exc))


# ---------------------------------------------------------------------------
# Personal invites (owner invites someone by email to be a roommate)
# ---------------------------------------------------------------------------
def _app_url() -> Optional[str]:
    """Use the configured public URL for emailed invitations."""
    return os.environ.get("APP_URL", "").strip().rstrip("/") or None


def _invite_out(row: dict, app_url: Optional[str]) -> dict:
    return {
        **{k: row[k] for k in ("id", "roommate_id", "roommate", "email", "code", "expires_at")},
        "link": f"{app_url}/?invite={row['code']}" if app_url else None,
    }


def _send_invite_email(invite: dict) -> Optional[str]:
    """Email the invite; returns None when sent, else why it wasn't."""
    household, roommate = invite["household"], invite["roommate"]
    expires = invite["expires_at"].strftime("%d %b %Y")
    steps = (
        f"Open wattSplit, sign in with this email ({invite['email']}), choose "
        f"\"Join with a code\" and enter: {invite['code']}"
    )
    text = (
        f"You've been added as {roommate} in {household} on wattSplit, the flat's electricity bill "
        f"splitter.\n\n"
        + (f"Join here: {invite['link']}\n\nOr: " if invite["link"] else "")
        + f"{steps}\n\nThis invite expires on {expires}."
    )
    e = html.escape
    button = (
        f'<p><a href="{e(invite["link"])}" style="background:#4f46e5;color:#fff;padding:10px 18px;'
        f'border-radius:6px;text-decoration:none;display:inline-block">Join {e(household)}</a></p>'
        if invite["link"] else ""
    )
    body = (
        f"<p>You've been added as <b>{e(roommate)}</b> in <b>{e(household)}</b> on wattSplit, the flat's "
        f"electricity bill splitter.</p>{button}"
        f"<p>{'Or open' if button else 'Open'} wattSplit, sign in with this email ({e(invite['email'])}), "
        f"choose <i>Join with a code</i> and enter:</p>"
        f"<p style=\"font-size:22px;letter-spacing:4px;font-family:monospace\"><b>{e(invite['code'])}</b></p>"
        f"<p style=\"color:#64748b\">This invite expires on {expires}.</p>"
    )
    try:
        result = mailer.send_email(
            invite["email"], f"You're invited to {household} on wattSplit", text, html=body,
            category="Roommate invite",
        )
    except Exception as exc:  # Mailtrap/SDK errors: the owner can share the link instead
        # The service's own message can name accounts or settings, so it stays in the server log.
        log.warning("Invite email failed: %s", type(exc).__name__)
        return "The email service is unavailable right now"
    if not getattr(result, "success", None) and not (isinstance(result, dict) and result.get("success")):
        return "The email service didn't accept the message"
    return None


@app.post("/api/roommates/{roommate_id}/invite", response_model=InviteSent)
def invite_roommate(roommate_id: int, payload: InviteCreate, member: CurrentMember):
    """Owner: invite someone by email to be this roommate (link + code, emailed to them)."""
    if not member.is_owner:
        raise HTTPException(status_code=403, detail="Only the household owner can invite roommates")
    roommate = db.get_roommate(member.hid, roommate_id)
    if roommate is None:
        raise HTTPException(status_code=404, detail="Roommate not found")
    if roommate["linked"]:
        raise HTTPException(status_code=409, detail=f"{roommate['name']} has already joined")
    if payload.email.strip().lower() == (db.user_email(member.user_id) or "").strip().lower():
        raise HTTPException(status_code=422, detail="That's your own email. Invite the roommate on theirs.")
    ratelimit.check(ratelimit.invite_emails, member.user_id,
                    "You've sent a lot of invites today. Share the link or code instead, or try tomorrow.")
    invite = db.create_invite(member.hid, roommate_id, payload.email, member.user_id)
    out = _invite_out(invite, _app_url())
    error = _send_invite_email({**invite, "link": out["link"]})
    return {**out, "email_sent": error is None, "email_error": error}


@app.get("/api/invites", response_model=List[InviteOut])
def list_invites(hid: OwnedHouseholdId):
    app_url = _app_url()
    return [_invite_out(i, app_url) for i in db.list_invites(hid)]


@app.delete("/api/invites/{invite_id}", status_code=204)
def revoke_invite(invite_id: int, hid: OwnedHouseholdId):
    if not db.delete_invite(hid, invite_id):
        raise HTTPException(status_code=404, detail="Invite not found")
    return None


@app.get("/api/invites/lookup/{code}", response_model=InviteLookup)
def lookup_invite(request: Request, code: str = Path(..., min_length=4, max_length=16)):
    """No sign-in needed: lets an invite link greet the person before they log in (email masked)."""
    ratelimit.check(ratelimit.invite_lookups, ratelimit.client_ip(request))
    ratelimit.check(ratelimit.invite_lookups_total, "all")
    try:
        invite = db.lookup_invite(code)
    except db.InviteError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    return {"household": invite["household"], "roommate": invite["roommate"],
            "email": db.mask_email(invite["email"])}


@app.post("/api/invites/accept", response_model=HouseholdOut)
def accept_invite(payload: InviteAccept, claims: Annotated[dict, Depends(current_claims)]):
    ratelimit.check(ratelimit.join_attempts, claims["sub"])
    try:
        return db.accept_invite(payload.code, claims["sub"], claims.get("email"))
    except db.InviteError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))


# ---------------------------------------------------------------------------
# Roommates
# ---------------------------------------------------------------------------
@app.get("/api/roommates", response_model=List[RoommateOut])
def list_roommates(hid: HouseholdId):
    return db.list_roommates(hid)


@app.post("/api/roommates", response_model=RoommateOut, status_code=201)
def create_roommate(payload: RoommateCreate, hid: OwnedHouseholdId):
    try:
        return db.add_roommate(
            hid,
            name=payload.name,
            join_date=payload.join_date or "",
            leave_date=payload.leave_date or "",
            is_active=payload.is_active,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@app.put("/api/roommates/{roommate_id}", response_model=RoommateOut)
def update_roommate(roommate_id: int, payload: RoommateCreate, hid: OwnedHouseholdId):
    try:
        updated = db.update_roommate(
            hid,
            roommate_id,
            name=payload.name,
            join_date=payload.join_date or "",
            leave_date=payload.leave_date or "",
            is_active=payload.is_active,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    if updated is None:
        raise HTTPException(status_code=404, detail="Roommate not found")
    return updated


@app.delete("/api/roommates/{roommate_id}/link", status_code=204)
def unlink_roommate(roommate_id: int, hid: OwnedHouseholdId):
    """Owner: detach whichever login is linked to this roommate."""
    _require_roommate(hid, roommate_id)
    db.unlink_roommate(hid, roommate_id)
    return None


# ---------------------------------------------------------------------------
# The signed-in user ("My dashboard")
# ---------------------------------------------------------------------------
@app.get("/api/me", response_model=MeOut)
def me(member: CurrentMember):
    roommate = None if member.roommate_id is None else db.get_roommate(member.hid, member.roommate_id)
    return {"role": member.role, "roommate": roommate, "voice_enabled": voice.enabled()}


@app.post("/api/me/roommate", response_model=MeOut)
def link_my_roommate(payload: LinkRoommate, member: CurrentMember):
    """Say which roommate you are: add yourself by name, or (owner) pick an existing one."""
    if member.roommate_id is not None:
        raise HTTPException(status_code=409, detail=db.ALREADY_LINKED)
    try:
        if payload.roommate_id is not None:
            roommate = db.link_roommate(member.hid, payload.roommate_id, member.user_id, member.is_owner)
        else:
            roommate = db.add_self(
                member.hid,
                name=payload.name,
                join_date=date.today().strftime("%Y-%m"),
                user_id=member.user_id,
            )
    except db.LinkError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    return {"role": member.role, "roommate": roommate, "voice_enabled": voice.enabled()}


@app.delete("/api/me/roommate", status_code=204)
def unlink_my_roommate(member: CurrentMember):
    db.unlink_user(member.hid, member.user_id)
    return None


def _payment_page(rows: list[dict], limit: int) -> dict:
    page = rows[:limit]
    oldest = page[-1] if len(rows) > limit else None
    return {
        "rows": [_recharge_out(row) for row in page],
        "next_cursor": {"date": oldest["date"], "id": oldest["id"]} if oldest else None,
    }


@app.get("/api/me/dashboard", response_model=Dashboard)
def my_dashboard(member: CurrentMember, payment_limit: Annotated[int | None, Query(ge=1, le=100)] = None):
    if member.roommate_id is None:
        raise HTTPException(status_code=404, detail="Link your login to a roommate first")
    data = db.HouseholdData(member.hid)
    roommate = next(r for r in data.roommate_rows if r["id"] == member.roommate_id)
    payments = [r for r in data.recharge_rows if r["roommate_id"] == roommate["id"]]
    if payment_limit is None:
        page = {"rows": [_recharge_out(r) for r in payments], "next_cursor": None}
    else:
        page = _payment_page(payments[-(payment_limit + 1):][::-1], payment_limit)
    return {
        "roommate": roommate,
        **calc.personal_dashboard(roommate["name"], data),
        "recharges": page["rows"],
        "next_payment_cursor": page["next_cursor"],
        "biggest_payment": max((float(r["amount"]) for r in payments), default=0.0),
    }


@app.get("/api/me/recharges", response_model=PaymentPage)
def my_recharge_page(member: CurrentMember, before_date: date, before_id: int = Query(gt=0),
                     limit: int = Query(25, ge=1, le=100)):
    if member.roommate_id is None:
        raise HTTPException(status_code=404, detail="Link your login to a roommate first")
    rows = db.roommate_recharge_page(member.hid, member.roommate_id, limit + 1, before_date, before_id)
    return _payment_page(rows, limit)


# ---------------------------------------------------------------------------
# Months
# ---------------------------------------------------------------------------
@app.get("/api/months", response_model=List[MonthOut])
def list_months(hid: HouseholdId):
    return db.list_months(hid)


@app.get("/api/months/{month}", response_model=MonthDetail)
def get_month(month: MonthParam, hid: HouseholdId):
    months = db.list_months(hid)
    row = next((m for m in months if m["month"] == month), None)
    if row is None:
        raise HTTPException(status_code=404, detail="Month not found")
    readings = db.list_readings(hid)
    by_roommate: dict = {}
    for r in readings:
        by_roommate.setdefault(r["roommate_id"], {})[r["month"]] = (
            r["current_reading"], r["start_reading"], r["old_meter_final"]
        )
    fallbacks = []
    for rid, history in by_roommate.items():
        last_known = calc.reading_starts([m["month"] for m in months], history)[month].fallback
        if last_known is not None:
            fallbacks.append({"roommate_id": rid, "current_reading": last_known})
    return {
        **row,
        "readings": [r for r in readings if r["month"] == month],
        "previous_readings": db.previous_readings(hid, month),
        "fallback_readings": fallbacks,
    }


@app.post("/api/months", response_model=MonthOut, status_code=201)
def create_month(payload: MonthCreate, hid: OwnedHouseholdId):
    try:
        return db.add_month(
            hid,
            month=payload.month,
            monthly_bill=payload.monthly_bill,
            dg_bill=payload.dg_bill,
            main_start_reading=payload.main_start_reading,
            main_end_reading=payload.main_end_reading,
            notes=payload.notes,
            meter_opening_balance=payload.meter_opening_balance,
            meter_recharge=payload.meter_recharge,
            meter_closing_balance=payload.meter_closing_balance,
        )
    except ValueError as exc:
        status = 409 if "already exists" in str(exc) else 422
        raise HTTPException(status_code=status, detail=str(exc))


@app.put("/api/months/{month}", response_model=MonthOut)
def update_month(month: MonthParam, payload: MonthUpdate, hid: OwnedHouseholdId):
    try:
        updated = db.update_month(hid, month, **payload.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    if updated is None:
        raise HTTPException(status_code=404, detail="Month not found")
    return updated


@app.delete("/api/months/{month}", status_code=204)
def delete_month(month: MonthParam, hid: OwnedHouseholdId):
    """Owner: delete the month and its meter readings. Payments stay (they're by date)."""
    try:
        deleted = db.delete_month(hid, month, calc.starts_to_keep)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    if not deleted:
        raise HTTPException(status_code=404, detail="Month not found")
    return None


MAX_REPORT_BYTES = 2 * 1024 * 1024


async def _read_body(request: Request, limit: int, too_large: str) -> bytes:
    """The raw body, refused with 413 as soon as it passes ``limit`` bytes (never read whole first)."""
    length = request.headers.get("content-length")
    if length is not None:
        try:
            declared = int(length)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid Content-Length")
        if declared > limit:
            raise HTTPException(status_code=413, detail=too_large)
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise HTTPException(status_code=413, detail=too_large)
    return bytes(body)


@app.post("/api/meter-report", response_model=MeterReportResult)
async def import_meter_report(request: Request, hid: OwnedHouseholdId, dry_run: bool = Query(False)):
    """
    Owner: upload the meter provider's Monthly Consumption Report (.xlsx, sent
    as the raw request body). ``dry_run=true`` only previews what would change.
    """
    content = await _read_body(request, MAX_REPORT_BYTES, "The report file is too large (max 2 MB)")
    try:
        months = await run_in_threadpool(meter_report.parse, content)
    except meter_report.ReportError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    existing = {m["month"]: m for m in await run_in_threadpool(db.list_months, hid)}
    if not dry_run:
        await run_in_threadpool(db.import_meter_months, hid, months)
    return {
        "imported": not dry_run,
        "months": [
            {
                **m,
                "rate_per_unit": m["monthly_bill"] / m["units"] if m["units"] else 0.0,
                "exists": m["month"] in existing,
                "current_bill": existing.get(m["month"], {}).get("monthly_bill"),
            }
            for m in months
        ],
    }


# ---------------------------------------------------------------------------
# Readings
# ---------------------------------------------------------------------------
def _require_forward_meter(history: calc.Readings, month: str, changed: tuple) -> None:
    error = calc.reading_error(history, history, {**history, month: changed}, month)
    if error:
        raise HTTPException(status_code=422, detail=error)


@app.put("/api/readings/{month}/{roommate_id}")
def update_reading(month: MonthParam, roommate_id: int, payload: ReadingUpdate, member: CurrentMember):
    history = db.roommate_readings(member.hid, roommate_id)
    if month not in history:
        raise HTTPException(status_code=404, detail="Month not found")
    _require_editable_roommate(member, roommate_id)
    fields = payload.model_dump(include=payload.model_fields_set - {"new_meter"})
    current, start, old_final = calc.Reading(*history[month])
    if "old_meter_final" in fields and fields["old_meter_final"] is None:
        if old_final is None:
            del fields["old_meter_final"]  # nothing to clear
        else:
            # Not replaced after all: the new meter's start goes with it, or it would become the month's start.
            fields.setdefault("start_reading", None)
    if fields.get("start_reading") == 0 and start != 0 and not payload.new_meter:
        raise HTTPException(
            status_code=422,
            detail="A start reading of 0 is only for a brand-new meter. Otherwise enter what the meter showed.",
        )
    changed = (
        fields.get("current_reading", current),
        fields.get("start_reading", start),
        fields.get("old_meter_final", old_final),
    )
    _require_forward_meter(history, month, changed)
    try:
        db.set_reading(member.hid, month, roommate_id, **fields)
    except db.SchemaBehind:
        raise HTTPException(
            status_code=503, detail="Meter replacement isn't switched on yet: the database needs its update first."
        )
    return {"month": month, "roommate_id": roommate_id, **fields}


@app.delete("/api/readings/{month}/{roommate_id}", status_code=204)
def delete_reading(month: MonthParam, roommate_id: int, member: CurrentMember):
    _require_editable_roommate(member, roommate_id)
    history = db.roommate_readings(member.hid, roommate_id)
    if month in history:
        _require_forward_meter(history, month, (None, None, None))
    if not db.delete_reading(member.hid, month, roommate_id):
        raise HTTPException(status_code=404, detail="No reading for that month")
    return None


# ---------------------------------------------------------------------------
# Recharges
# ---------------------------------------------------------------------------
def _require_editable_recharge(member: Member, recharge_id: int) -> None:
    existing = db.get_recharge(member.hid, recharge_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Recharge not found")
    _require_editable_roommate(member, existing["roommate_id"])


@app.get("/api/recharges", response_model=List[RechargeOut])
def list_recharges(hid: HouseholdId, month: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}$")):
    if month is not None:
        try:
            date.fromisoformat(f"{month}-01")
        except ValueError:
            raise HTTPException(status_code=422, detail="Use a valid billing month (YYYY-MM)")
    return [_recharge_out(r) for r in db.list_recharges(hid, month)]


@app.post("/api/recharges", response_model=RechargeOut, status_code=201)
def create_recharge(payload: RechargeCreate, member: CurrentMember):
    _require_editable_roommate(member, payload.roommate_id)
    rid = db.add_recharge(
        member.hid,
        date=payload.recharge_date.isoformat(),
        roommate_id=payload.roommate_id,
        amount=payload.amount,
        notes=payload.notes or "",
        meter=payload.meter,
    )
    return _recharge_out(db.get_recharge(member.hid, rid))


@app.put("/api/recharges/{recharge_id}", response_model=RechargeOut)
def update_recharge(recharge_id: int, payload: RechargeUpdate, member: CurrentMember):
    _require_editable_recharge(member, recharge_id)
    data = payload.model_dump(exclude_unset=True, by_alias=True)
    if data.get("roommate_id") is not None:
        _require_editable_roommate(member, data["roommate_id"])
    if data.get("date") is not None:
        data["date"] = data["date"].isoformat()
    if not db.update_recharge(member.hid, recharge_id, **data):
        raise HTTPException(status_code=404, detail="Recharge not found")
    return _recharge_out(db.get_recharge(member.hid, recharge_id))


@app.delete("/api/recharges/{recharge_id}", status_code=204)
def delete_recharge(recharge_id: int, member: CurrentMember):
    _require_editable_recharge(member, recharge_id)
    if not db.delete_recharge(member.hid, recharge_id):
        raise HTTPException(status_code=404, detail="Recharge not found")
    return None


# ---------------------------------------------------------------------------
# Settling up (roommates paying each other back)
# ---------------------------------------------------------------------------
def _require_settlement_party(member: Member, from_id: int, to_id: int) -> None:
    """The owner may send any payment for verification; others only ones they pay or receive."""
    if member.is_owner:
        _require_roommate(member.hid, from_id)
        _require_roommate(member.hid, to_id)
    elif member.roommate_id not in (from_id, to_id):
        raise HTTPException(status_code=403, detail="You can only record payments you made or received")
    else:
        _require_roommate(member.hid, from_id)
        _require_roommate(member.hid, to_id)


def _settlement_out(row: dict, member: Member, logins) -> dict:
    return {
        **row,
        "receiver_joined": row["status"] != settlements.VERIFYING or row["receiver_user_id"] is not None,
        "actions": settlements.allowed_actions(row, member.user_id, member.roommate_id, logins),
    }


@app.get("/api/settle-up", response_model=SettleUp)
def settle_up(member: CurrentMember, include_balances: bool = True):
    """Who pays whom to bring every balance to zero, what's in verification, and what's been recorded."""
    data = db.HouseholdData(member.hid)
    result = {
        **calc.household_settle_up(data, today=date.today().isoformat()),
        "settlements": [_settlement_out(s, member, data.logins) for s in data.settlement_rows],
    }
    if include_balances:
        # Totals to date include months and payments beyond the settlement cutoff.
        result["balances"] = calc.household_balances(data)
    return result


@app.post("/api/settlements", response_model=SettlementOut, status_code=201)
def create_settlement(payload: SettlementCreate, member: CurrentMember, tasks: BackgroundTasks):
    """
    "I paid": the payment waits in verification until the receiver marks it
    received. One the receiver records themselves is received straight away.
    """
    from_id, to_id = payload.from_roommate_id, payload.to_roommate_id
    if from_id == to_id:
        raise HTTPException(status_code=422, detail="Choose two different roommates")
    _require_settlement_party(member, from_id, to_id)
    # The phone's date can be a day ahead of the server's (UTC).
    paid_on = payload.settlement_date or date.today()
    if paid_on > date.today() + timedelta(days=1):
        raise HTTPException(status_code=422, detail="The payment date can't be in the future")
    amount = round(payload.amount, 2)
    logins: set = set()

    def decide(data, sent_today: int) -> str:
        logins.update(data.logins)
        return settlements.new_status(
            calc.household_settle_up(data, today=date.today().isoformat()),
            data.settlement_rows,
            data.logins,
            {r["id"]: r["name"] for r in data.roommate_rows},
            user_id=member.user_id,
            roommate_id=member.roommate_id,
            from_id=from_id,
            to_id=to_id,
            amount=amount,
            sent_today=sent_today,
        )

    try:
        row = db.add_settlement(
            member.hid,
            date=paid_on.isoformat(),
            from_roommate_id=from_id,
            to_roommate_id=to_id,
            amount=amount,
            notes=payload.notes or "",
            created_by=member.user_id,
            decide=decide,
        )
    except settlements.NotAllowed as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    tasks.add_task(settlement_mail.notify, row["status"], member.hid, row, member.user_id)
    return _settlement_out(row, member, logins)


@app.post("/api/settlements/{settlement_id}/{action}", response_model=SettlementOut)
def respond_to_settlement(
    settlement_id: int,
    action: settlements.Action,
    member: CurrentMember,
    tasks: BackgroundTasks,
    payload: Optional[SettlementResponse] = None,
):
    """Mark received / not received, cancel, or undo (which takes both roommates)."""
    reason = " ".join(((payload.reason if payload else None) or "").split())
    if action == "not_received" and not reason:
        raise HTTPException(status_code=422, detail="Say why, so the payer knows what to check")
    logins: set = set()

    def check(row: dict, known_logins: set) -> None:
        logins.update(known_logins)
        if action not in settlements.allowed_actions(row, member.user_id, member.roommate_id, known_logins):
            if action == "received" and row["status"] == settlements.VERIFYING:
                raise settlements.NotAllowed(
                    403, f"Only {row['to_roommate']}, on their own login, can mark this received"
                )
            raise settlements.NotAllowed(409, "You can't do that with this payment. Refresh to see where it stands.")

    try:
        changed = db.respond_settlement(member.hid, settlement_id, member.user_id, action, reason, check)
    except settlements.NotAllowed as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    if changed is None:
        raise HTTPException(status_code=404, detail="Payment not found")
    before, after = changed
    if action != "withdraw_undo":
        # Who asked for an undo is cleared once it's answered, so take it from before.
        row = {**after, "undo_side": after["undo_side"] or before["undo_side"]}
        tasks.add_task(settlement_mail.notify, action, member.hid, row, member.user_id)
    return _settlement_out(after, member, logins)


# ---------------------------------------------------------------------------
# Voice payments
# ---------------------------------------------------------------------------
MAX_VOICE_BYTES = 1024 * 1024  # ~1 minute of compressed speech; the app stops at 15 s


@app.post("/api/voice/payment", response_model=VoicePaymentDraft)
async def voice_payment(
    request: Request,
    member: CurrentMember,
    today: Optional[date] = Query(None, description="The phone's date, for 'today' and 'yesterday'"),
):
    """
    A recording of someone saying a payment ("500 rupees yesterday in DG"),
    sent as the raw body, turned into a draft. Nothing is saved.
    """
    if not voice.enabled():
        raise HTTPException(status_code=503, detail="Voice entry isn't set up on this server")
    if not voice.allow(member.user_id):
        raise HTTPException(status_code=429, detail="Too many recordings. Wait a minute and try again.")
    content = await _read_body(request, MAX_VOICE_BYTES, "The recording is too long")
    if not content:
        raise HTTPException(status_code=422, detail="The recording is empty")
    try:
        text = await run_in_threadpool(voice.transcribe, content, request.headers.get("content-type", ""))
    except voice.VoiceError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc))
    if not text:
        raise HTTPException(status_code=422, detail="Didn't catch that. Try again, a little closer to the phone.")
    # The phone's date (the server runs on UTC), if it's plausible.
    server_today = date.today()
    ref = today if today is not None and abs(today - server_today) <= timedelta(days=1) else server_today
    return {"transcript": text, **voice.parse_payment(text, ref)}


# ---------------------------------------------------------------------------
# Calculation & history
# ---------------------------------------------------------------------------
@app.get("/api/calculate/{month}", response_model=MonthCalculation)
def calculate_month(month: MonthParam, hid: HouseholdId, include_running: bool = True):
    try:
        return calc.calculate_month(month, db.HouseholdData(hid), include_running=include_running)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/history", response_model=List[RunningBalance])
def history(hid: HouseholdId):
    """Balances to date for every roommate: all bills so far minus all payments."""
    return calc.household_balances(db.HouseholdData(hid))


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------
@app.get("/api/export/{month}")
def export_month(month: MonthParam, hid: HouseholdId):
    try:
        content = export.generate_month_report(month, db.HouseholdData(hid))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return Response(
        content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{month}_report.xlsx"'},
    )
