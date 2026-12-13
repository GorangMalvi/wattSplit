"""
Pydantic request/response models for the electricity bill splitter backend.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, model_validator


# ---------------------------------------------------------------------------
# Limits on what the app accepts. Only request models use these: the response
# models still read back older rows that were saved before the limits existed.
# Infinity and NaN are refused everywhere: one stored infinite number breaks
# every page of the flat and sends settle up into an endless loop.
# ---------------------------------------------------------------------------
NAME_MAX = 80
NOTES_MAX = 500
MAX_READING = 1e9  # a meter shows at most 9 digits
MAX_MONEY = 1e7  # ₹1 crore: far above any flat's electricity
SubReading = Annotated[float, Field(ge=0, le=MAX_READING, allow_inf_nan=False)]
MainReading = Annotated[float, Field(ge=-MAX_READING, le=MAX_READING, allow_inf_nan=False)]
Money = Annotated[float, Field(ge=0, le=MAX_MONEY, allow_inf_nan=False)]
Payment = Annotated[float, Field(gt=0, le=MAX_MONEY, allow_inf_nan=False)]
Balance = Annotated[float, Field(ge=-MAX_MONEY, le=MAX_MONEY, allow_inf_nan=False)]
Name = Annotated[str, Field(min_length=1, max_length=NAME_MAX)]
Notes = Annotated[str, Field(max_length=NOTES_MAX)]
MonthText = Annotated[str, Field(max_length=7, description="YYYY-MM, or empty")]


# ---------------------------------------------------------------------------
# Households
# ---------------------------------------------------------------------------
class HouseholdCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=NAME_MAX, description="Flat / household name")


class HouseholdJoin(BaseModel):
    invite_code: str = Field(..., min_length=4, max_length=16)


class HouseholdOut(BaseModel):
    id: UUID
    name: str
    invite_code: str
    role: str


EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class AccountHousehold(BaseModel):
    id: UUID
    name: str
    role: str
    others: int  # other members
    blocks: bool  # owned with others in it: hand it over before deleting the account


class AccountOut(BaseModel):
    email: Optional[str]
    households: List[AccountHousehold]


class MemberOut(BaseModel):
    """A login in the household, for the owner's members list."""
    user_id: str
    role: str
    email: Optional[str] = None  # masked
    roommate_id: Optional[int] = None
    roommate: Optional[str] = None
    joined_at: datetime


class JoinCodeOut(BaseModel):
    invite_code: str


class OwnerChange(BaseModel):
    roommate_id: int = Field(..., ge=1)


class InviteCreate(BaseModel):
    email: str = Field(..., max_length=254, pattern=EMAIL_PATTERN)


class InviteOut(BaseModel):
    id: int
    roommate_id: int
    roommate: str
    email: str
    code: str
    link: Optional[str] = Field(None, description="Join link, when the app's public URL is known")
    expires_at: datetime


class InviteSent(InviteOut):
    email_sent: bool
    email_error: Optional[str] = None


class InviteLookup(BaseModel):
    """What an invite link shows before signing in."""
    household: str
    roommate: str
    email: str


class InviteAccept(BaseModel):
    code: str = Field(..., min_length=4, max_length=16)


# ---------------------------------------------------------------------------
# Roommates
# ---------------------------------------------------------------------------
class RoommateBase(BaseModel):
    name: str = Field(..., min_length=1, description="Display name of the roommate")
    join_date: Optional[str] = Field(None, description="YYYY-MM month the roommate joined")
    leave_date: Optional[str] = Field(None, description="YYYY-MM month the roommate left")
    is_active: bool = Field(True, description="Whether the roommate is currently active")


class RoommateCreate(RoommateBase):
    name: Name = Field(..., description="Display name of the roommate")
    join_date: Optional[MonthText] = None
    leave_date: Optional[MonthText] = None


class RoommateOut(RoommateBase):
    id: int = Field(..., description="Roommate id")
    linked: bool = Field(False, description="Whether a login is linked to this roommate")


# ---------------------------------------------------------------------------
# Months
# ---------------------------------------------------------------------------
class MonthBase(BaseModel):
    month: str = Field(..., pattern=r"^\d{4}-\d{2}$", description="Billing month in YYYY-MM format")
    main_start_reading: Optional[float] = Field(None, description="Main meter reading at start of month")
    main_end_reading: Optional[float] = Field(None, description="Main meter reading at end of month")
    monthly_bill: float = Field(..., ge=0, description="Electricity bill amount (excluding DG)")
    dg_bill: float = Field(0.0, ge=0, description="DG bill amount")
    notes: Optional[str] = Field(None, description="Free-form notes")


class MeterBalances(BaseModel):
    """
    Prepaid main meter money for the month (entered by hand or from the meter
    report). When all three are set, monthly_bill = opening + recharge - closing.
    """
    meter_opening_balance: Optional[float] = Field(None, description="Balance at month start (can be negative)")
    meter_recharge: Optional[float] = Field(None, ge=0, description="Recharged into the meter this month")
    meter_closing_balance: Optional[float] = Field(None, description="Balance at month end, carried forward")


class MonthCreate(MonthBase, MeterBalances):
    """A blank opening balance is carried over from the previous month's closing balance."""
    main_start_reading: Optional[MainReading] = None
    main_end_reading: Optional[MainReading] = None
    monthly_bill: Money
    dg_bill: Money = 0.0
    notes: Optional[Notes] = None
    meter_opening_balance: Optional[Balance] = None
    meter_recharge: Optional[Money] = None
    meter_closing_balance: Optional[Balance] = None


class MonthUpdate(BaseModel):
    main_start_reading: Optional[MainReading] = None
    main_end_reading: Optional[MainReading] = None
    monthly_bill: Optional[Money] = None
    dg_bill: Optional[Money] = None
    notes: Optional[Notes] = None
    meter_opening_balance: Optional[Balance] = None
    meter_recharge: Optional[Money] = None
    meter_closing_balance: Optional[Balance] = None


class MonthOut(MonthBase, MeterBalances):
    pass


class MeterReportMonth(BaseModel):
    month: str
    main_start_reading: float
    main_end_reading: float
    units: float
    energy_charge: Optional[float]
    meter_opening_balance: float
    meter_recharge: float
    meter_closing_balance: float
    monthly_bill: float = Field(..., description="Amount deducted: opening + recharge - closing")
    rate_per_unit: float
    exists: bool = Field(..., description="Month already in the app (will be updated)")
    current_bill: Optional[float] = Field(None, description="Its monthly bill before this import")


class MeterReportResult(BaseModel):
    imported: bool
    months: List[MeterReportMonth]


class MonthDetail(MonthOut):
    readings: List[ReadingOut] = []
    # Last month's month-end readings: where this month starts for each roommate.
    previous_readings: List[PreviousReading] = []
    # The last known reading before this month: its start when there's neither of the above.
    fallback_readings: List[PreviousReading] = []


# ---------------------------------------------------------------------------
# Readings
# ---------------------------------------------------------------------------
class ReadingOut(BaseModel):
    month: str
    roommate_id: int
    current_reading: Optional[float] = Field(None, description="Sub-meter at month end")
    start_reading: Optional[float] = Field(None, description="Sub-meter at month start, when entered")
    old_meter_final: Optional[float] = Field(
        None, description="Meter replaced this month: the old one's last reading (the other two are the new one's)"
    )


class PreviousReading(BaseModel):
    roommate_id: int
    current_reading: float


class ReadingUpdate(BaseModel):
    """Send any of the readings; a field sent as null is cleared."""
    current_reading: Optional[SubReading] = None
    start_reading: Optional[SubReading] = None
    old_meter_final: Optional[SubReading] = None
    new_meter: bool = Field(False, description="Confirms a start_reading of 0: the meter is brand new")

    @model_validator(mode="after")
    def something_to_set(self) -> "ReadingUpdate":
        if not self.model_fields_set & {"current_reading", "start_reading", "old_meter_final"}:
            raise ValueError("Send current_reading, start_reading and/or old_meter_final")
        return self


# ---------------------------------------------------------------------------
# Recharges
# ---------------------------------------------------------------------------
Meter = Literal["main", "dg"]


class RechargeBase(BaseModel):
    model_config = {"populate_by_name": True}
    recharge_date: date = Field(..., alias="date", description="Date of payment / recharge")
    roommate_id: int = Field(..., ge=1)
    amount: float = Field(..., gt=0)
    notes: Optional[str] = Field(None, description="Free-form notes")
    meter: Meter = Field("main", description="Paid towards the main meter or the DG")


class RechargeCreate(RechargeBase):
    amount: Payment
    notes: Optional[Notes] = None
    month: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}$", description="Optional month tag")


class RechargeUpdate(BaseModel):
    model_config = {"populate_by_name": True}
    recharge_date: Optional[date] = Field(None, alias="date")
    roommate_id: Optional[int] = Field(None, ge=1)
    amount: Optional[Payment] = None
    notes: Optional[Notes] = None
    meter: Optional[Meter] = None


class RechargeOut(RechargeBase):
    id: int
    month: str


# ---------------------------------------------------------------------------
# Calculation / split
# ---------------------------------------------------------------------------
class RoommateSplit(BaseModel):
    roommate_id: int
    name: str
    previous_reading: Optional[float]
    current_reading: float
    sub_units: float
    common_share: float
    total_units: float
    energy_charge: float
    dg_share: float
    total_bill: float
    recharges: float
    balance: float
    # Per meter: energy charge vs main payments, DG share vs DG payments.
    recharges_main: float
    recharges_dg: float
    main_balance: float
    dg_balance: float


class RunningBalance(BaseModel):
    roommate_id: int
    name: str
    total_bill_cumulative: float
    total_recharges_cumulative: float
    balance: float
    main_bill_cumulative: float
    main_recharges_cumulative: float
    main_balance: float
    dg_bill_cumulative: float
    dg_recharges_cumulative: float
    dg_balance: float
    settled_cumulative: float = 0.0  # paid to (+) / received from (-) roommates
    units_cumulative: float = 0.0  # units billed: own meter + share of common
    own_units_cumulative: float = 0.0


class CalculationSummary(BaseModel):
    main_units: float
    rate_per_unit: float
    total_bill: float
    dg_bill: float
    # Common units = main_units - sub_units_total (never below 0), shared
    # equally: common_share each among active_roommates.
    sub_units_total: Optional[float] = None
    common_units: Optional[float] = None
    common_share: Optional[float] = None
    active_roommates: Optional[int] = None
    # Sub-meters showing more units than the main meter (readings taken on
    # different dates): the bill is then split by own units, rate = bill / those.
    units_mismatch: Optional[float] = None


class MonthCalculation(BaseModel):
    month: str
    summary: CalculationSummary
    roommates: List[RoommateSplit]
    running_balances: List[RunningBalance]


# ---------------------------------------------------------------------------
# The signed-in user ("My dashboard")
# ---------------------------------------------------------------------------
class MeOut(BaseModel):
    role: str
    roommate: Optional[RoommateOut] = None
    voice_enabled: bool = False  # the server can turn spoken payments into drafts


class DevLoginStatus(BaseModel):
    enabled: bool
    code: Optional[str] = None


class DevLogin(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    code: str = Field(..., max_length=10)


class DevLoginToken(BaseModel):
    """For supabase.auth.verifyOtp({ token_hash, type })."""
    token_hash: str
    type: str


class VoicePaymentDraft(BaseModel):
    """A spoken payment, understood but not saved: the app shows it to check first."""
    transcript: str
    amount: Optional[float] = None  # None: no amount heard
    date: date
    date_said: bool  # False: nothing said about the date, so it's today
    meter: Literal["main", "dg"]
    meter_said: bool


class LinkRoommate(BaseModel):
    """Either pick an existing roommate or add a new one with this name."""
    roommate_id: Optional[int] = Field(None, ge=1)
    name: Optional[Name] = None

    @model_validator(mode="after")
    def exactly_one(self) -> "LinkRoommate":
        if (self.roommate_id is None) == (self.name is None):
            raise ValueError("Send either roommate_id or name")
        return self


class DashboardMonth(BaseModel):
    month: str
    previous_reading: Optional[float]
    previous_editable: bool = Field(..., description="No reading last month: start_reading can be set")
    start_reading: Optional[float]
    fallback_reading: Optional[float] = Field(None, description="Last known reading, used without a start_reading")
    old_meter_final: Optional[float] = None  # meter replaced this month
    current_reading: Optional[float]
    sub_units: Optional[float]
    is_active: bool
    billed: bool = Field(..., description="False until the month's split can be calculated")
    rate_per_unit: Optional[float]
    common_share: Optional[float]
    total_units: Optional[float]
    energy_charge: Optional[float]
    dg_share: Optional[float]
    total_bill: Optional[float]
    recharges: float
    recharges_main: float
    recharges_dg: float
    balance: Optional[float]
    main_balance: Optional[float]
    dg_balance: Optional[float]


class PaymentCursor(BaseModel):
    date: date
    id: int


class PaymentPage(BaseModel):
    rows: List[RechargeOut]
    next_cursor: Optional[PaymentCursor]


class Dashboard(BaseModel):
    roommate: RoommateOut
    months: List[DashboardMonth]
    recharges: List[RechargeOut]
    next_payment_cursor: Optional[PaymentCursor] = None
    biggest_payment: float = 0.0
    total_bill_cumulative: float
    total_recharges_cumulative: float
    balance: float
    main_bill_cumulative: float
    main_recharges_cumulative: float
    main_balance: float
    dg_bill_cumulative: float
    dg_recharges_cumulative: float
    dg_balance: float
    settled_cumulative: float = 0.0
    units_cumulative: float = 0.0
    own_units_cumulative: float = 0.0


# ---------------------------------------------------------------------------
# Settling up between roommates
# ---------------------------------------------------------------------------
class SettlementCreate(BaseModel):
    from_roommate_id: int
    to_roommate_id: int
    amount: float = Field(..., ge=0.01, le=MAX_MONEY, allow_inf_nan=False)
    settlement_date: Optional[date] = Field(None, alias="date")
    notes: Optional[str] = Field("", max_length=200)

    model_config = {"populate_by_name": True}


class SettlementResponse(BaseModel):
    reason: Optional[str] = Field(None, max_length=200, description="Required for not_received")


class SettlementOut(BaseModel):
    id: int
    date: str
    from_roommate_id: int
    from_roommate: str
    to_roommate_id: int
    to_roommate: str
    amount: float
    notes: str
    status: Literal["verifying", "received", "not_received", "cancelled", "undone"]
    receiver_joined: bool  # False: waits until the receiver joins with the owner's invite
    emailed: bool
    responded_by_email: Optional[str] = None  # masked
    reject_reason: Optional[str] = None
    undo_side: Optional[Literal["payer", "receiver"]] = None
    actions: List[str] = Field(..., description="What the signed-in user may do (settlements.Action)")


class SettlePosition(BaseModel):
    roommate_id: int
    name: str
    balance: float  # owes (+) / is owed (-), until payments are received
    waiting_out: float
    waiting_in: float
    to_pay: float  # left once what's waiting is counted
    to_receive: float


class SettleWaitingFor(BaseModel):
    month: str
    missing: List[str]
    needs_bill: bool


class Transfer(BaseModel):
    from_roommate_id: int
    from_roommate: str
    to_roommate_id: int
    to_roommate: str
    amount: float


class FuturePayment(BaseModel):
    id: int
    date: str
    roommate: str
    amount: float
    meter: str


class SettleUp(BaseModel):
    """Payments that leave everyone even, as of the last complete month, and the settlements recorded so far."""
    transfers: List[Transfer]
    positions: List[SettlePosition] = []
    waiting_for: List[SettleWaitingFor] = []
    # Electricity nobody has recorded paying for, shared equally in the transfers
    # (0 when every payment is recorded).
    unpaid_total: float
    unpaid_each: float
    # Left in the meter after through_month: prepaid, so it stays as credit.
    meter_balance: float = 0.0
    through_month: Optional[str] = None
    # Paid after through_month, for a month not billed yet: not settled now.
    later_payments_total: float = 0.0
    # Dated after today: probably a wrong date.
    future_payments: List[FuturePayment] = []
    settlements: List[SettlementOut]
    balances: List[RunningBalance] = Field(default_factory=list)
