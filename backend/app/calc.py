"""
Bill-splitting logic per the spec formula.
"""
from __future__ import annotations

import math
from calendar import month_name, monthrange
from typing import Any, Dict, Iterable, List, NamedTuple, Optional, Tuple

import pandas as pd

from .db import HouseholdData


def _month_end_date(month: str) -> str:
    """Return the last day of ``month`` (YYYY-MM) as YYYY-MM-DD."""
    year, mon = int(month[:4]), int(month[5:7])
    last_day = monthrange(year, mon)[1]
    return f"{year:04d}-{mon:02d}-{last_day:02d}"


def _roommate_is_active(roommate: str, month: str, roommates_df: pd.DataFrame) -> bool:
    """
    A roommate is active for a given month if they are marked active and
    their join/leave dates (when present) bracket the month.
    """
    row = roommates_df[roommates_df["name"] == roommate]
    if row.empty:
        return True  # Default to active if not in registry.
    r = row.iloc[0]
    join = str(r.get("join_date") or "").strip()
    leave = str(r.get("leave_date") or "").strip()
    if join and month < join:
        return False
    if leave and month > leave:
        return False
    # Inactive: only up to the month they left.
    return bool(r.get("is_active", True)) or bool(leave)


# One roommate's readings: month -> (month-end reading, start reading, old
# meter's last reading). The third is only set when the meter was replaced that
# month, and may be left off; the other two are then the new meter's.
Readings = Dict[str, Tuple[Optional[float], ...]]


class Reading(NamedTuple):
    current: Optional[float] = None
    start: Optional[float] = None
    old_final: Optional[float] = None

    @property
    def replaced(self) -> bool:
        return self.old_final is not None


def units_used(reading: Reading, previous: Optional[float]) -> float:
    """A month's units: with a replaced meter, what the old one used plus what the new one did."""
    if previous is None:
        # No prior or start reading => treat the whole current reading as
        # consumption (a first month entered without a start reading).
        return reading.current
    if reading.replaced and reading.start is not None:
        return (reading.old_final - previous) + (reading.current - reading.start)
    return reading.current - previous


class MonthStart(NamedTuple):
    previous: Optional[float]  # where the month's units are counted from
    editable: bool             # no reading last month, so a start reading applies
    fallback: Optional[float]  # the last known reading, used without a start reading


def reading_starts(months: Iterable[str], readings: Readings) -> Dict[str, MonthStart]:
    """
    Where each month starts for one roommate: last month's reading, else the
    start reading entered for the month, else the last known reading (so a
    skipped month's units are billed with the next reading). In a month the
    meter was replaced the start reading is the new meter's, so it isn't used.
    """
    starts: Dict[str, MonthStart] = {}
    last_month = last_known = None
    for m in sorted(months):
        reading = Reading(*readings.get(m, ()))
        current, start = reading.current, reading.start
        if last_month is not None:
            previous = last_month
        elif start is not None and not reading.replaced:
            previous = start
        else:
            previous = last_known
        starts[m] = MonthStart(previous, last_month is None and not reading.replaced, last_known)
        last_month = current
        last_known = current if current is not None else previous
    return starts


def reading_error(months: Iterable[str], before: Readings, after: Readings, month: str) -> Optional[str]:
    """
    Why changing ``month`` from ``before`` to ``after`` can't be saved, if it
    can't: the meter would run backwards in that month, or in a later one that
    was fine until now. Months that were already backwards don't block the
    change, so old mistakes can be corrected one month at a time.

    Likewise a month-end reading needs somewhere to count from: a first one
    can't be saved without a start reading, and a change can't take away what a
    later month counts from. Months saved before this rule stay as they are.
    """
    months = sorted(months)

    old, new = Reading(*before.get(month, ())), Reading(*after.get(month, ()))
    if new.replaced:
        if new.current is None or new.start is None:
            return ("A replaced meter needs all three: the old meter's last reading, the new meter's start "
                    "and its reading at month end.")
        if month in months and reading_starts(months, after)[month].previous is None:
            return "There's no earlier reading of the old meter to count from. Enter only a start reading instead."
    elif old.replaced and new.current is None:
        if any(v is not None for m in months if m > month for v in after.get(m, ())):
            return "Later readings count from the new meter, so correct this month instead of removing it."

    def backwards(readings: Readings) -> Dict[str, Tuple[float, float, str]]:
        found = {}
        for m, start in reading_starts(months, readings).items():
            problem = _backwards(Reading(*readings.get(m, ())), start.previous)
            if problem:
                found[m] = problem
        return found

    was = backwards(before)
    for m, (current, previous, what) in backwards(after).items():
        if m != month and m in was:
            continue
        end, start, name = _plain(current), _plain(previous), f"{month_name[int(m[5:7])]} {m[:4]}"
        if m == month:
            return f"The {name} {what} ({end}) can't be lower than where it starts ({start}). Check the meter."
        return f"That would put the {name} {what} ({end}) below where it starts ({start}). Check both readings."

    def without_start(readings: Readings) -> List[str]:
        return [m for m, start in reading_starts(months, readings).items()
                if start.previous is None and readings.get(m, (None, None))[0] is not None]

    had_none = without_start(before)
    end_changed = before.get(month, (None, None))[0] != after.get(month, (None, None))[0]
    for m in without_start(after):
        name = f"{month_name[int(m[5:7])]} {m[:4]}"
        if m == month and (end_changed or m not in had_none):
            return (f"Enter the start reading for {name} first: what the meter showed "
                    "at the start of the month, or on moving in.")
        if m != month and m not in had_none:
            return f"The {name} reading is counted from this one, so correct it instead of removing it."
    return None


def starts_to_keep(months: Iterable[str], readings: Readings, month: str) -> Dict[str, float]:
    """
    Start readings to save so that deleting ``month`` is safe, for one roommate.

    A later month normally carries on from the month before the deleted one.
    When there's no reading to carry on from, or an old start reading would
    take over, it keeps counting from where it did. Raises ValueError when a
    meter would run backwards.
    """
    months = sorted(months)
    if Reading(*readings.get(month, ())).replaced and any(
        v is not None for m in months if m > month for v in readings.get(m, ())
    ):
        raise ValueError(
            "A meter was replaced in this month and later readings count from the new one, so it can't be deleted."
        )
    before = reading_starts(months, readings)
    left = [m for m in months if m != month]
    after = {m: v for m, v in readings.items() if m != month}
    later = [m for m in left if m > month]
    kept: Dict[str, float] = {}
    for m in later:
        now, old = reading_starts(left, after)[m], before[m].previous
        if old is None or now.previous == old or not now.editable:
            continue
        current, start, _ = Reading(*after.get(m, ()))
        unknown = now.previous is None and (current is not None or m == later[0])
        if start is not None or unknown:
            after[m], kept[m] = (current, old), old

    starts = reading_starts(left, after)
    for m in later:
        reading, now, old = Reading(*after.get(m, ())), starts[m].previous, before[m].previous
        name = f"{month_name[int(m[5:7])]} {m[:4]}"
        if reading.replaced and now is None and old is not None:
            raise ValueError(
                f"The meter replaced in {name} counts from this month's reading, so it can't be deleted."
            )
        if _backwards(reading, now) and not _backwards(reading, old):  # it was fine until now
            raise ValueError(
                f"Deleting this month would put the {name} reading below "
                f"the one before it ({_plain(now)}). Correct that reading first."
            )
    return kept


def _backwards(reading: Reading, previous: Optional[float]) -> Optional[Tuple[float, float, str]]:
    """(reading, what it's below, which reading) when a meter ran backwards that month."""
    if reading.current is None:
        return None
    if reading.replaced:
        if previous is not None and reading.old_final < previous:
            return reading.old_final, previous, "old meter's last reading"
        if reading.start is not None and reading.current < reading.start:
            return reading.current, reading.start, "new meter's reading"
    elif previous is not None and reading.current < previous:
        return reading.current, previous, "reading"
    return None


def _plain(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".")


def _split_month(month: str, data: HouseholdData) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Split ``month``'s bill between the roommates active that month.

    Returns ``(summary, rows)``, one row per roommate keyed by name.
    Raises ValueError when the month is missing or has no usable readings.
    """
    month_row = data.get_month(month)
    if month_row is None:
        raise ValueError(f"Month {month} not found")

    monthly_bill = float(month_row["monthly_bill"]) if pd.notna(month_row["monthly_bill"]) else 0.0
    dg_bill = float(month_row["dg_bill"]) if pd.notna(month_row["dg_bill"]) else 0.0
    main_start = float(month_row["main_start_reading"]) if pd.notna(month_row["main_start_reading"]) else 0.0
    main_end = float(month_row["main_end_reading"]) if pd.notna(month_row["main_end_reading"]) else main_start

    main_units = main_end - main_start

    readings_df = data.get_readings(month)
    if readings_df.empty:
        raise ValueError(f"No readings found for {month}")

    roommates_df = data.get_roommates()

    known_months = data.get_months()["month"].astype(str).tolist()
    history = data.readings_by_roommate()

    # Active roommates = those with a current reading and still active this month.
    active_rows = []
    for _, r in readings_df.iterrows():
        name = str(r["roommate"]).strip()
        if pd.isna(r["current_reading"]):
            continue
        if not _roommate_is_active(name, month, roommates_df):
            continue
        mine = history[str(r["roommate"])]
        start = reading_starts(known_months, mine)[month]
        active_rows.append((name, Reading(*mine[month]), start.previous))

    active_count = len(active_rows)
    if active_count == 0:
        raise ValueError(f"No active roommates for {month}")

    sum_sub_units = 0.0
    split_rows: List[Dict[str, Any]] = []
    for name, reading, previous in active_rows:
        current = reading.current
        sub_units = units_used(reading, previous)
        sum_sub_units += sub_units
        split_rows.append({
            "roommate": name,
            "previous_reading": previous,
            "current_reading": current,
            "sub_units": sub_units,
        })

    common_units = main_units - sum_sub_units
    # Sub-meters above the main meter: their readings were taken later than the
    # main meter's (e.g. sub-meters on the 3rd, the report up to the 30th), or
    # the main readings are missing. There are no common units then, and the
    # bill is split in proportion to each roommate's own units, so the split
    # still adds up to exactly what the meter charged. Next month starts from
    # the actual readings, so the extra days are billed then.
    units_mismatch = max(-common_units, 0.0)
    if common_units < 0:
        common_units = 0.0
    common_share = common_units / active_count

    billed_units = max(main_units, sum_sub_units)
    rate = monthly_bill / billed_units if billed_units > 0 else 0.0
    dg_share = dg_bill / active_count

    # Recharges for this month only, per meter.
    recharges_df = data.get_recharges()
    month_start = f"{month}-01"
    month_end = _month_end_date(month)
    month_recharges: Dict[str, Dict[str, float]] = {}
    for _, rec in recharges_df.iterrows():
        name = str(rec["roommate"]).strip()
        amount = float(rec["amount"]) if pd.notna(rec["amount"]) else 0.0
        date = str(rec["date"]) if pd.notna(rec["date"]) else ""
        if month_start <= date <= month_end:
            paid = month_recharges.setdefault(name, {"main": 0.0, "dg": 0.0})
            paid[_meter(rec)] += amount

    for row in split_rows:
        total_units = row["sub_units"] + common_share
        energy_charge = total_units * rate
        total_bill = energy_charge + dg_share
        paid = month_recharges.get(row["roommate"], {"main": 0.0, "dg": 0.0})
        rec = paid["main"] + paid["dg"]
        row.update({
            "common_share": common_share,
            "total_units": total_units,
            "energy_charge": energy_charge,
            "dg_share": dg_share,
            "total_bill": total_bill,
            "recharges": rec,
            "balance": total_bill - rec,
            # Main meter: energy charge vs main payments; DG: DG share vs DG payments.
            "recharges_main": paid["main"],
            "recharges_dg": paid["dg"],
            "main_balance": energy_charge - paid["main"],
            "dg_balance": dg_share - paid["dg"],
        })

    summary = {
        "main_units": main_units,
        "rate_per_unit": rate,
        "total_bill": monthly_bill + dg_bill,
        "dg_bill": dg_bill,
        # How the common units came about: main meter - all sub-meters, shared equally.
        "sub_units_total": sum_sub_units,
        "common_units": common_units,
        "common_share": common_share,
        "active_roommates": active_count,
        # Units the sub-meters show beyond the main meter (0 when they fit).
        "units_mismatch": units_mismatch,
    }
    return summary, split_rows


def running_balances(data: HouseholdData, upto: Optional[str] = None,
                     all_settlements: bool = False) -> List[Dict[str, Any]]:
    """
    Cumulative bill, units, payments and balance per roommate: the sum of every
    month's split up to ``upto`` (YYYY-MM) and every recharge dated on or
    before the end of that month. ``upto=None`` means all months and all
    recharges so far. ``all_settlements`` counts every recorded settle-up
    payment whatever its date (settling up happens after the bills).
    """
    totals: Dict[str, Dict[str, float]] = {}

    def entry(name: str) -> Dict[str, float]:
        return totals.setdefault(name, {"main_bill": 0.0, "dg_bill": 0.0, "main": 0.0, "dg": 0.0, "settled": 0.0,
                                        "units": 0.0, "own_units": 0.0})

    for m in sorted(data.get_months()["month"].dropna().astype(str).tolist()):
        if upto is not None and m > upto:
            break
        try:
            _, rows = _split_month(m, data)
        except ValueError:
            continue  # month without readings yet: nothing billed
        for row in rows:
            e = entry(row["roommate"])
            e["main_bill"] += row["energy_charge"]
            e["dg_bill"] += row["dg_share"]
            e["units"] += row["total_units"]
            e["own_units"] += row["sub_units"]

    last_day = _month_end_date(upto) if upto is not None else None
    for _, rec in data.get_recharges().iterrows():
        date = str(rec["date"]) if pd.notna(rec["date"]) else ""
        if last_day is not None and date > last_day:
            continue
        amount = float(rec["amount"]) if pd.notna(rec["amount"]) else 0.0
        entry(str(rec["roommate"]).strip())[_meter(rec)] += amount

    # Paying a roommate back: the payer has paid that much more, the receiver
    # has been repaid it. Counted against the main meter (balances by meter
    # still add up to the total).
    for s in getattr(data, "settlement_rows", []):
        if s.get("status", "received") != "received":
            continue  # in verification, not received, cancelled or undone
        if last_day is not None and not all_settlements and s["date"] > last_day:
            continue
        amount = float(s["amount"])
        entry(s["from_roommate"])["settled"] += amount
        entry(s["to_roommate"])["settled"] -= amount

    balances = []
    for name in sorted(totals):
        t = totals[name]
        main_bill, dg_bill = round(t["main_bill"], 2), round(t["dg_bill"], 2)
        main_paid, dg_paid = round(t["main"], 2), round(t["dg"], 2)
        settled = round(t["settled"], 2)
        total_bill = round(t["main_bill"] + t["dg_bill"], 2)
        recharges = round(t["main"] + t["dg"], 2)
        balances.append({
            "roommate": name,
            "total_bill_cumulative": total_bill,
            "total_recharges_cumulative": recharges,
            # Paid to (+) or received from (-) other roommates when settling up.
            "settled_cumulative": settled,
            # Units billed (own meter + share of common) and own meter alone.
            "units_cumulative": round(t["units"], 2),
            "own_units_cumulative": round(t["own_units"], 2),
            "balance": round(total_bill - recharges - settled, 2),
            "main_bill_cumulative": main_bill,
            "main_recharges_cumulative": main_paid,
            "main_balance": round(main_bill - main_paid - settled, 2),
            "dg_bill_cumulative": dg_bill,
            "dg_recharges_cumulative": dg_paid,
            "dg_balance": round(dg_bill - dg_paid, 2),
        })
    return balances


def _meter(rec: Any) -> str:
    """Which meter a recharge row paid for; rows from before the column existed are main."""
    return "dg" if rec.get("meter") == "dg" else "main"


def calculate_month(month: str, data: HouseholdData, *, include_running: bool = True) -> Dict[str, Any]:
    """
    Calculate the full split for ``month``.

    Returns a dict matching ``MonthCalculation`` in ``models.py``.
    """
    summary, split_rows = _split_month(month, data)

    # ------------------------------------------------------------------
    # Shape response for the frontend.
    # ------------------------------------------------------------------
    frontend_roommates = []
    for row in split_rows:
        rid = data.get_roommate_id_by_name(row["roommate"])
        if rid is None:
            # Should not happen for active roommates, but guard anyway.
            continue
        frontend_roommates.append({
            "roommate_id": rid,
            "name": row["roommate"],
            "previous_reading": row["previous_reading"],
            "current_reading": row["current_reading"],
            "sub_units": row["sub_units"],
            "common_share": row["common_share"],
            "total_units": row["total_units"],
            "energy_charge": row["energy_charge"],
            "dg_share": row["dg_share"],
            "total_bill": row["total_bill"],
            "recharges": row["recharges"],
            "balance": row["balance"],
            "recharges_main": row["recharges_main"],
            "recharges_dg": row["recharges_dg"],
            "main_balance": row["main_balance"],
            "dg_balance": row["dg_balance"],
        })

    return {
        "month": month,
        "summary": summary,
        "roommates": frontend_roommates,
        "running_balances": household_balances(data, upto=month) if include_running else [],
    }


def settle_up(balances: List[Dict[str, Any]], meter_balance: float = 0.0,
              waiting: Iterable[Dict[str, Any]] = ()) -> Dict[str, Any]:
    """
    Who pays whom so that every balance ends at zero.

    ``balances``: household_balances rows (``roommate_id``, ``name``,
    ``balance``; positive = owes). With every payment recorded, they add up
    to minus ``meter_balance``: money still in the meter is prepaid
    electricity, and stays as credit for whoever paid it in. Anything beyond
    that is a gap (the meter's starting balance, recharges not entered in the
    app), shared equally. Then the biggest debtor pays the biggest creditor
    until nobody owes, which takes the fewest payments.

    ``waiting``: payments in verification. They don't change what anyone owes
    yet, but they're reserved, so only the rest is suggested.
    """
    people = [b for b in balances if b.get("roommate_id") is not None]
    if not people:
        return {"transfers": [], "positions": [], "unpaid_total": 0.0, "unpaid_each": 0.0,
                "meter_balance": round(meter_balance, 2)}
    gap = round(sum(b["balance"] for b in people) + meter_balance, 2)
    if abs(gap) <= 0.01 * len(people):
        gap = 0.0  # each balance is rounded to paise: up to a paisa each is rounding, not a gap
    each = gap / len(people)
    owes = {b["roommate_id"]: b["balance"] - each for b in people}
    names = {b["roommate_id"]: b["name"] for b in people}

    owed_now = dict(owes)
    waiting_out: Dict[int, float] = {}
    waiting_in: Dict[int, float] = {}
    for w in waiting:
        payer, receiver, amount = w["from_roommate_id"], w["to_roommate_id"], float(w["amount"])
        for rid, name in ((payer, w["from_roommate"]), (receiver, w["to_roommate"])):
            names.setdefault(rid, name)
            owed_now.setdefault(rid, 0.0)
            owes.setdefault(rid, 0.0)
        waiting_out[payer] = waiting_out.get(payer, 0.0) + amount
        waiting_in[receiver] = waiting_in.get(receiver, 0.0) + amount
        owes[payer] -= amount
        owes[receiver] += amount
    positions = [
        {
            "roommate_id": rid, "name": names[rid],
            "balance": round(owed_now[rid], 2),
            "waiting_out": round(waiting_out.get(rid, 0.0), 2),
            "waiting_in": round(waiting_in.get(rid, 0.0), 2),
            # Left once everything waiting is counted.
            "to_pay": round(max(owes[rid], 0.0), 2),
            "to_receive": round(max(-owes[rid], 0.0), 2),
        }
        for rid in owes
    ]

    transfers = []
    # Each transfer settles at least one person, so there are fewer transfers than people.
    # The cap and the finiteness check stop a bad stored number from looping forever.
    for _ in range(2 * len(owes)):
        debtor = max(owes, key=lambda r: owes[r])
        creditor = min(owes, key=lambda r: owes[r])
        amount = round(min(owes[debtor], -owes[creditor]), 2)
        if not math.isfinite(amount) or amount < 0.02:
            break  # a paisa is rounding, left over from payments of rounded amounts
        transfers.append({
            "from_roommate_id": debtor, "from_roommate": names[debtor],
            "to_roommate_id": creditor, "to_roommate": names[creditor],
            "amount": amount,
        })
        owes[debtor] -= amount
        owes[creditor] += amount
    return {"transfers": transfers, "positions": positions, "unpaid_total": gap, "unpaid_each": round(each, 2),
            "meter_balance": round(meter_balance, 2)}


def settle_through(data: HouseholdData) -> Tuple[Optional[str], List[Dict[str, Any]]]:
    """
    The month settle up works up to, and what later billed months wait for.

    A month can be settled up to once it has a bill and, up to it, nobody
    active is missing a reading that a later one hasn't caught up (a skipped
    month is billed with the next reading). Settling a half-entered month
    would have people confirm wrong amounts.
    """
    months = sorted(data.get_months()["month"].dropna().astype(str).tolist())
    billed = []
    for m in months:
        try:
            _split_month(m, data)
            billed.append(m)
        except ValueError:
            pass
    if not billed:
        return None, []

    roommates, history = data.get_roommates(), data.readings_by_roommate()
    read = {name: [m for m, values in by_month.items() if values[0] is not None]
            for name, by_month in history.items()}
    missing = [(m, str(name)) for m in months for name in roommates["name"]
               if m not in read.get(str(name), []) and _roommate_is_active(str(name), m, roommates)]

    def unread(upto: str) -> List[Tuple[str, str]]:
        return [(m, name) for m, name in missing
                if m <= upto and not any(m < later <= upto for later in read.get(name, []))]

    def has_bill(m: str) -> bool:
        row = data.get_month(m)
        return any(pd.notna(row[k]) and float(row[k]) > 0 for k in ("monthly_bill", "dg_bill"))

    through = next((m for m in reversed(billed) if has_bill(m) and not unread(m)), None)
    latest = billed[-1]
    if through == latest:
        return through, []
    waiting: Dict[str, Dict[str, Any]] = {}
    for m, name in unread(latest):
        waiting.setdefault(m, {"month": m, "missing": [], "needs_bill": False})["missing"].append(name)
    if not has_bill(latest):
        waiting.setdefault(latest, {"month": latest, "missing": [], "needs_bill": False})["needs_bill"] = True
    return through, [waiting[m] for m in sorted(waiting)]


def household_settle_up(data: HouseholdData, today: str) -> Dict[str, Any]:
    """
    settle_up for the household as of the last complete month (settle_through):
    its bills, the payments up to its end, every settle-up payment, and what
    was left in the meter then (its closing balance). Payments after that month
    are for a month not settled yet, so they wait; ones dated after ``today``
    are listed as likely date mistakes.
    """
    last, waiting_for = settle_through(data)
    meter_balance = 0.0
    if last is not None:
        closing = data.get_month(last)["meter_closing_balance"]
        meter_balance = float(closing) if closing is not None and pd.notna(closing) else 0.0
    balances = (household_balances(data, upto=last, all_settlements=True) if last is not None else [])
    waiting = [s for s in getattr(data, "settlement_rows", []) if s.get("status") == "verifying"]
    plan = settle_up(balances, meter_balance, waiting)

    later = [r for r in data.recharge_rows if last is not None and r["date"] > _month_end_date(last)]
    return {
        **plan,
        "through_month": last,
        "waiting_for": waiting_for,
        "later_payments_total": round(sum(float(r["amount"]) for r in later), 2),
        "future_payments": [
            {"id": r["id"], "date": r["date"], "roommate": r["roommate"], "amount": r["amount"], "meter": r.get("meter") or "main"}
            for r in data.recharge_rows if r["date"] > today
        ],
    }


def household_balances(data: HouseholdData, upto: Optional[str] = None,
                       all_settlements: bool = False) -> List[Dict[str, Any]]:
    """``running_balances`` shaped for the frontend (``RunningBalance`` in models.py)."""
    shaped = []
    for b in running_balances(data, upto, all_settlements):
        rid = data.get_roommate_id_by_name(b["roommate"])
        if rid is None:
            # Skip non-roommate entries such as "DG".
            continue
        shaped.append({"roommate_id": rid, "name": b["roommate"],
                       **{k: v for k, v in b.items() if k != "roommate"}})
    return shaped


def personal_dashboard(roommate: str, data: HouseholdData) -> Dict[str, Any]:
    """
    One roommate's view of every month: their readings, their split of the
    bill once it can be calculated, what they paid, and the balance to date.
    """
    recharges_df = data.get_recharges()
    mine = recharges_df[recharges_df["roommate"] == roommate]

    history = data.readings_by_roommate().get(roommate, {})
    starts = reading_starts(data.get_months()["month"].astype(str).tolist(), history)
    months = []
    for m in sorted(data.get_months()["month"].dropna().astype(str).tolist()):
        previous, editable, fallback = starts[m]
        start = data.get_start_reading(m, roommate)
        current = data.get_reading(m, roommate)
        reading = Reading(*history.get(m, ()))
        this_month = mine[mine["date"].astype(str).str.startswith(m)]
        is_dg = this_month["meter"] == "dg"
        paid_dg = float(this_month[is_dg]["amount"].sum())
        paid_main = float(this_month[~is_dg]["amount"].sum())
        paid = paid_main + paid_dg
        row: Dict[str, Any] = {
            "month": m,
            "previous_reading": previous,
            # No reading last month: the start reading can be entered for this month.
            "previous_editable": editable,
            "fallback_reading": fallback,
            "start_reading": start,
            "current_reading": current,
            "old_meter_final": reading.old_final,
            "sub_units": None if current is None else units_used(reading, previous),
            "is_active": _roommate_is_active(roommate, m, data.get_roommates()),
            "billed": False,
            "rate_per_unit": None,
            "common_share": None,
            "total_units": None,
            "energy_charge": None,
            "dg_share": None,
            "total_bill": None,
            "recharges": paid,
            "recharges_main": paid_main,
            "recharges_dg": paid_dg,
            "balance": None,
            "main_balance": None,
            "dg_balance": None,
        }
        try:
            summary, split_rows = _split_month(m, data)
        except ValueError:
            split_rows = []
        split = next((r for r in split_rows if r["roommate"] == roommate), None)
        if split is not None:
            row.update({
                "billed": True,
                "rate_per_unit": summary["rate_per_unit"],
                "sub_units": split["sub_units"],
                "common_share": split["common_share"],
                "total_units": split["total_units"],
                "energy_charge": split["energy_charge"],
                "dg_share": split["dg_share"],
                "total_bill": split["total_bill"],
                "balance": split["total_bill"] - paid,
                "main_balance": split["energy_charge"] - paid_main,
                "dg_balance": split["dg_share"] - paid_dg,
            })
        months.append(row)

    totals = next((b for b in running_balances(data) if b["roommate"] == roommate), None)
    if totals is None:  # nothing billed or paid yet
        totals = {k: 0.0 for k in TOTAL_KEYS}
    return {"months": months, **{k: totals[k] for k in TOTAL_KEYS}}


TOTAL_KEYS = [
    "total_bill_cumulative", "total_recharges_cumulative", "balance",
    "main_bill_cumulative", "main_recharges_cumulative", "main_balance",
    "dg_bill_cumulative", "dg_recharges_cumulative", "dg_balance",
    "settled_cumulative", "units_cumulative", "own_units_cumulative",
]
