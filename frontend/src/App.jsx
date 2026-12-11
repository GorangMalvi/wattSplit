import { useEffect, useMemo, useRef, useState } from 'react';
import { HouseholdApiProvider, useHouseholdApi } from './householdApi';
import { formatMoney, formatMonth, formatNumber, meterBill } from './format';
import MonthSelector from './components/MonthSelector';
import NewMonthForm from './components/NewMonthForm';
import MeterReportImport from './components/MeterReportImport';
import MeterBalanceFields from './components/MeterBalanceFields';
import RoommatesTable from './components/RoommatesTable';
import SettleUpCard from './components/SettleUpCard';
import SummaryCard from './components/SummaryCard';
import TotalsTable from './components/TotalsTable';
import ReadingsTable from './components/ReadingsTable';
import RechargesTable from './components/RechargesTable';
import BillSplitTable from './components/BillSplitTable';
import BalanceCard from './components/BalanceCard';
import LoadingSpinner from './components/LoadingSpinner';
import ErrorAlert from './components/ErrorAlert';
import MyDashboard, { LinkRoommateCard } from './components/MyDashboard';

// Mirrors calc._roommate_is_active on the backend.
function isActiveIn(roommate, month) {
  const join = roommate.join_date || '';
  const leave = roommate.leave_date || '';
  if (join && month < join) return false;
  if (leave && month > leave) return false;
  return roommate.is_active || Boolean(leave);
}

// Last tab the user had open, so a page refresh returns to it.
const VIEW_KEY = 'wattsplit.view';

function readStoredView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'household' ? 'household' : 'mine';
  } catch {
    return 'mine';
  }
}

function storeView(view) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Storage unavailable (private mode etc.): just don't remember it.
  }
}

// Owner only: delete the whole household, after typing its name.
function DeleteHouseholdCard({ household, onDeleted }) {
  const { deleteHousehold } = useHouseholdApi();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const matches = name.trim() === household.name.trim();

  const remove = async (e) => {
    e.preventDefault();
    if (!matches) return;
    setBusy(true);
    setError(null);
    try {
      await deleteHousehold(name.trim());
      onDeleted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="card border-rose-200">
      <h2 className="text-lg font-semibold text-rose-700">Delete household</h2>
      <p className="mb-4 mt-1 text-sm text-slate-600">
        Deletes <span className="font-semibold">{household.name}</span> for everyone: all its months, meter
        readings, payments, roommates and members. This can&apos;t be undone.
      </p>
      {error && <ErrorAlert message={error} />}
      <form onSubmit={remove} className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="delete-household-name" className="text-xs font-medium text-slate-500">
            Type the household name to confirm
          </label>
          <input
            id="delete-household-name"
            placeholder={household.name}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button type="submit" disabled={!matches || busy} className="btn-danger">
          {busy ? 'Deleting…' : 'Delete household'}
        </button>
      </form>
    </div>
  );
}

// household: the active household ({ id, name, … }); onHouseholdDeleted: after
// the owner deletes it (Root then switches to another one).
function App(props) {
  return (
    <HouseholdApiProvider householdId={props.household.id} userId={props.userId}>
      <HouseholdDashboard {...props} />
    </HouseholdApiProvider>
  );
}

function MonthSkeleton() {
  return (
    <div className="card" role="status">
      <span className="sr-only">Loading billing month</span>
      <div aria-hidden="true" className="space-y-3 motion-safe:animate-pulse">
        <div className="grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((item) => <div key={item} className="h-24 rounded-lg bg-slate-100" />)}
        </div>
        <div className="h-52 rounded-lg bg-slate-100" />
      </div>
    </div>
  );
}

const EMPTY_ROWS = [];

function HouseholdDashboard({ household, onHouseholdDeleted }) {
  const {
    getMonths, getMonth, createMonth, updateMonth, getRoommates, createRoommate,
    updateRoommate, getCalculate, getSettleUp, getHistory, getRecharges, createRecharge,
    updateRecharge, deleteMonth, deleteRecharge, updateReading, downloadExport,
    getMe, unlinkRoommate, getInvites, inviteRoommate, revokeInvite, makeOwner,
  } = useHouseholdApi();
  const [months, setMonths] = useState([]);
  const [roommates, setRoommates] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [monthData, setMonthData] = useState(null);
  const [monthEdits, setMonthEdits] = useState({});
  const [calcData, setCalcData] = useState(null);
  const [recharges, setRecharges] = useState([]);
  const [plan, setPlan] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [history, setHistory] = useState(EMPTY_ROWS);
  const [monthsLoaded, setMonthsLoaded] = useState(false);
  const [monthPending, setMonthPending] = useState(false);
  const [loadErrors, setLoadErrors] = useState({});
  const monthReady = Boolean(selectedMonth && monthData?.month === selectedMonth);
  const loading = !monthsLoaded || monthPending;
  const monthForm = monthReady ? { ...monthData, ...monthEdits } : null;
  const currentMonth = useRef('');
  const monthRequest = useRef(null);
  const balanceVersion = useRef(0);
  const inviteVersion = useRef(0);
  const mutationPending = useRef(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [readingError, setReadingError] = useState(null); // shown by the readings, far below the top alert
  const [showNewMonth, setShowNewMonth] = useState(false);
  const [showImport, setShowImport] = useState(false);
  // Signed-in user's role and linked roommate; 'mine' = personal dashboard.
  const [me, setMe] = useState(null);
  const [invites, setInvites] = useState([]); // owner: pending roommate invites
  const [view, setView] = useState(readStoredView);
  const currentView = useRef(view);

  const isOwner = me?.role === 'owner';
  const myRoommateId = me?.roommate?.id;
  const showSettlementPlan = view === 'household' || Boolean(myRoommateId);
  const canEdit = (roommateId) => isOwner || roommateId === myRoommateId;

  const selectedMonthDetails = useMemo(
    () => months.find((m) => m.month === selectedMonth) || null,
    [months, selectedMonth]
  );

  const setLoadError = (key, err, retry) => {
    setLoadErrors((prev) => ({ ...prev, [key]: err ? { message: err.message, retry } : null }));
  };

  const loadInitial = async (isCurrent = () => true) => {
    setLoadError('startup', null);
    try {
      const [roommatesRes, meRes] = await Promise.all([getRoommates(), getMe()]);
      if (!isCurrent()) return;
      setMe(meRes);
      setRoommates(roommatesRes);
    } catch (err) {
      if (isCurrent()) setLoadError('startup', err, () => loadInitial());
    }
  };

  const selectMonth = (month) => {
    if (currentMonth.current === month) return;
    monthRequest.current?.abort();
    currentMonth.current = month;
    setMonthData(null);
    setMonthEdits({});
    setCalcData(null);
    setRecharges([]);
    setMonthPending(false);
    setLoadError('month', null);
    setSaveStatus(null);
    setReadingError(null);
    setConfirmDeleteMonth(false);
    setSelectedMonth(month);
  };

  const loadMonthList = async (preferredMonth, isCurrent = () => true) => {
    setLoadError('months', null);
    try {
      const items = await getMonths();
      if (!isCurrent()) return;
      const sorted = [...items].sort((a, b) => b.month.localeCompare(a.month));
      const next = [preferredMonth, currentMonth.current].find(
        (month) => sorted.some((item) => item.month === month)
      ) ?? sorted[0]?.month ?? '';
      setMonths(sorted);
      selectMonth(next);
      setMonthsLoaded(true);
    } catch (err) {
      if (isCurrent()) setLoadError('months', err, () => loadMonthList(preferredMonth));
    }
  };

  const loadMonthData = async (month, { quiet = false } = {}) => {
    if (!month || currentMonth.current !== month) return;
    monthRequest.current?.abort();
    const request = new AbortController();
    monthRequest.current = request;
    setMonthPending(!quiet);
    setLoadError('month', null);
    try {
      const [details, split, payments] = await Promise.all([
        getMonth(month, request.signal),
        getCalculate(month, request.signal).catch((err) => {
          if (err.status === 404) return null;
          throw err;
        }),
        getRecharges(month, request.signal),
      ]);
      if (request.signal.aborted) return;
      setMonthData(details);
      setCalcData(split);
      setRecharges(payments);
    } catch (err) {
      if (!request.signal.aborted) setLoadError('month', err, () => loadMonthData(month, { quiet }));
    } finally {
      if (!request.signal.aborted) setMonthPending(false);
    }
  };

  const loadBalances = async () => {
    const version = ++balanceVersion.current;
    const includeBalances = currentView.current === 'household';
    setBalanceLoading(true);
    setLoadError('balances', null);
    try {
      const result = await getSettleUp(includeBalances);
      // An older backend may serve the settlement plan without the combined totals.
      const totals = includeBalances ? result.balances ?? await getHistory() : null;
      if (version !== balanceVersion.current) return;
      setPlan(result);
      if (totals) setHistory(totals);
    } catch (err) {
      if (version === balanceVersion.current) setLoadError('balances', err, loadBalances);
    } finally {
      if (version === balanceVersion.current) setBalanceLoading(false);
    }
  };

  const loadInvites = async (isCurrent = () => true) => {
    const version = ++inviteVersion.current;
    setLoadError('invites', null);
    try {
      const result = await getInvites();
      if (isCurrent() && version === inviteVersion.current) setInvites(result);
    } catch (err) {
      if (isCurrent() && version === inviteVersion.current) {
        setLoadError('invites', err, () => loadInvites());
      }
    }
  };

  useEffect(() => {
    let current = true;
    void loadInitial(() => current);
    return () => { current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view !== 'household') return;
    let current = true;
    if (!monthsLoaded) void loadMonthList(undefined, () => current);
    return () => { current = false; };
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showSettlementPlan) return;
    void loadBalances();
    // A roommate may answer a settlement while this app is in the background.
    window.addEventListener('focus', loadBalances);
    return () => window.removeEventListener('focus', loadBalances);
  }, [view, showSettlementPlan]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view !== 'household' || !isOwner) return;
    let current = true;
    void loadInvites(() => current);
    return () => { current = false; };
  }, [view, isOwner]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view !== 'household' || !selectedMonth) return;
    void loadMonthData(selectedMonth, { quiet: monthReady });
    return () => monthRequest.current?.abort();
  }, [view, selectedMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshBilling = () => Promise.all([
    loadMonthData(currentMonth.current, { quiet: true }),
    loadBalances(),
  ]);

  const switchView = (next) => {
    currentView.current = next;
    setView(next);
    storeView(next);
  };

  const handleLinkChange = async (nextMe) => {
    setMe(nextMe ?? { ...me, roommate: null });
    try {
      setRoommates(await getRoommates());
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUnlink = async (roommateId) => {
    setSaving(true);
    try {
      await unlinkRoommate(roommateId);
      const [roommatesRes, meRes] = await Promise.all([getRoommates(), getMe()]);
      setRoommates(roommatesRes);
      setMe(meRes);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleMonthFieldChange = (field, value) => {
    setMonthEdits((prev) => ({ ...prev, [field]: value }));
    setSaveStatus(null);
  };

  const saveBilling = async (area, write, confirmation) => {
    if (mutationPending.current || saving || deletingMonth) return false;
    const month = currentMonth.current;
    mutationPending.current = true;
    setSaving(true);
    setError(null);
    setSaveStatus(null);
    if (area === 'reading') setReadingError(null);
    try {
      await write();
      if (currentMonth.current === month) setSaveStatus({ area, message: confirmation });
      void refreshBilling();
      return true;
    } catch (err) {
      if (area === 'reading') {
        if (currentMonth.current === month) setReadingError(err.message);
      } else {
        setError(err.message);
      }
      return false;
    } finally {
      mutationPending.current = false;
      setSaving(false);
    }
  };

  const saveMonthDetails = () => {
    if (!monthReady || loading || currentMonth.current !== selectedMonth) return;
    const optional = (value) => value === '' || value == null ? null : parseFloat(value);
    const payload = {
      main_start_reading: parseFloat(monthForm.main_start_reading) || 0,
      main_end_reading: parseFloat(monthForm.main_end_reading) || 0,
      monthly_bill: monthMeterBill !== null && monthMeterBill >= 0
        ? monthMeterBill : parseFloat(monthForm.monthly_bill) || 0,
      dg_bill: parseFloat(monthForm.dg_bill) || 0,
      notes: monthForm.notes || '',
      meter_opening_balance: optional(monthForm.meter_opening_balance),
      meter_recharge: optional(monthForm.meter_recharge),
      meter_closing_balance: optional(monthForm.meter_closing_balance),
    };
    return saveBilling('details', async () => {
      const updated = await updateMonth(selectedMonth, payload);
      setMonths((prev) => prev.map((m) => m.month === updated.month ? updated : m));
      if (currentMonth.current === selectedMonth) {
        setMonthData((prev) => ({ ...prev, ...updated }));
        setMonthEdits({});
      }
    }, `Saved details for ${formatMonth(selectedMonth)}`);
  };

  const handleReadingUpdate = (roommateId, fields) => {
    if (!monthReady || currentMonth.current !== selectedMonth) return false;
    return saveBilling(
      'reading',
      async () => {
        const reading = await updateReading(selectedMonth, roommateId, fields);
        if (currentMonth.current !== selectedMonth) return;
        setMonthData((previous) => {
          if (previous?.month !== selectedMonth) return previous;
          const stored = previous.readings.find((row) => row.roommate_id === roommateId);
          const rows = stored
            ? previous.readings.map((row) => row.roommate_id === roommateId ? { ...row, ...reading } : row)
            : [...previous.readings, reading];
          return { ...previous, readings: rows };
        });
      },
      `Saved reading for ${formatMonth(selectedMonth)}`
    );
  };

  const handleRechargeSave = (recharge) => saveBilling(
    'payment',
    async () => {
      const payment = recharge.id ? await updateRecharge(recharge.id, recharge) : await createRecharge(recharge);
      setRecharges((rows) => {
        const remaining = rows.filter((row) => row.id !== payment.id);
        if (payment.month !== currentMonth.current) return remaining;
        return [...remaining, payment].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      });
    },
    `Payment of ${formatMoney(recharge.amount)} saved`
  );

  const handleRechargeDelete = (id) => saveBilling('payment', async () => {
    await deleteRecharge(id);
    setRecharges((rows) => rows.filter((row) => row.id !== id));
  }, 'Payment deleted');

  const handleExport = async () => {
    if (!monthReady) return;
    try {
      await downloadExport(selectedMonth);
    } catch (err) {
      setError(err.message);
    }
  };

  const [confirmDeleteMonth, setConfirmDeleteMonth] = useState(false);
  const [deletingMonth, setDeletingMonth] = useState(false);

  const handleDeleteMonth = async () => {
    if (!monthReady || deletingMonth || saving) return;
    setDeletingMonth(true);
    setError(null);
    try {
      await deleteMonth(selectedMonth);
      setConfirmDeleteMonth(false);
      if (currentMonth.current === selectedMonth) selectMonth('');
      setMonths((prev) => prev.filter((m) => m.month !== selectedMonth));
      await Promise.all([loadMonthList(), loadBalances()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingMonth(false);
    }
  };

  const handleMeterImported = async (imported) => {
    setShowImport(false);
    const latest = imported[imported.length - 1]?.month;
    const reloadCurrent = latest === currentMonth.current;
    await Promise.all([
      loadMonthList(latest),
      loadBalances(),
      reloadCurrent ? loadMonthData(latest, { quiet: true }) : null,
    ]);
  };

  const handleCreateMonth = async (payload) => {
    setSaving(true);
    try {
      const created = await createMonth(payload);
      setShowNewMonth(false);
      setMonths((prev) => [created, ...prev.filter((m) => m.month !== created.month)]
        .sort((a, b) => b.month.localeCompare(a.month)));
      selectMonth(created.month);
      await loadBalances();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // email: optional; when given the new roommate is invited straight away.
  const handleRoommateAdd = async (payload, email) => {
    setSaving(true);
    try {
      const created = await createRoommate(payload);
      setRoommates((prev) => [...prev, created]);
      if (!email) return { roommate: created };
      const invite = await inviteRoommate(created.id, email);
      await loadInvites();
      return { roommate: created, invite };
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleInvite = async (roommateId, email) => {
    try {
      const invite = await inviteRoommate(roommateId, email);
      await loadInvites();
      return invite;
    } catch (err) {
      setError(err.message);
      return null;
    }
  };

  // Owner: hand the household over. Afterwards this login is a member.
  const handleMakeOwner = async (roommateId) => {
    setSaving(true);
    try {
      await makeOwner(roommateId);
      setMe(await getMe());
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeInvite = async (inviteId) => {
    try {
      await revokeInvite(inviteId);
      await loadInvites();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRoommateUpdate = async (id, payload) => {
    setSaving(true);
    try {
      const updated = await updateRoommate(id, payload);
      setRoommates((prev) => prev.map((r) => (r.id === id ? updated : r)));
      await refreshBilling();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Prepaid meter balances entered for the selected month -> its bill (or null).
  const monthMeterBill = meterBill(
    monthForm?.meter_opening_balance,
    monthForm?.meter_recharge,
    monthForm?.meter_closing_balance
  );
  const previousMonth = months.find((m) => m.month < selectedMonth);
  const hasMeterBalances = ['meter_opening_balance', 'meter_recharge', 'meter_closing_balance'].some(
    (f) => monthForm?.[f] !== null && monthForm?.[f] !== undefined && monthForm?.[f] !== ''
  );

  // Before any sub-meter reading there's no split, but the month summary only
  // needs the main meter and bill (same formulas as calc._split_month).
  const summary = useMemo(() => {
    if (calcData?.summary) return calcData.summary;
    if (!monthData) return {};
    const start = Number(monthData.main_start_reading) || 0;
    const end = Number(monthData.main_end_reading) || start;
    const bill = Number(monthData.monthly_bill) || 0;
    const dg = Number(monthData.dg_bill) || 0;
    const units = end - start;
    return {
      main_units: units,
      rate_per_unit: units ? bill / units : 0,
      total_bill: bill + dg,
      dg_bill: dg,
    };
  }, [calcData, monthData]);
  const splitRows = calcData?.roommates ?? EMPTY_ROWS;
  // Everything roommates recharged this month (recharges holds the selected month's).
  const rechargeTotals = useMemo(() => {
    const totals = { all: 0, main: 0, dg: 0 };
    for (const r of recharges) {
      const amount = Number(r.amount) || 0;
      totals.all += amount;
      totals[r.meter === 'dg' ? 'dg' : 'main'] += amount;
    }
    return totals;
  }, [recharges]);
  // One row per roommate active this month (or with a stored reading), so
  // readings can be entered before the first split exists.
  const readingRows = useMemo(() => {
    const splitById = Object.fromEntries(splitRows.map((r) => [r.roommate_id, r]));
    const readingById = Object.fromEntries((monthData?.readings || []).map((r) => [r.roommate_id, r]));
    // Last month's month-end reading is this month's start; without one the
    // start reading entered for this month is used, else the last known reading
    // (same rule as calc.reading_starts on the backend).
    const carriedById = Object.fromEntries(
      (monthData?.previous_readings || []).map((r) => [r.roommate_id, r.current_reading])
    );
    const fallbackById = Object.fromEntries(
      (monthData?.fallback_readings || []).map((r) => [r.roommate_id, r.current_reading])
    );
    return roommates
      .filter((rm) => readingById[rm.id] !== undefined || isActiveIn(rm, selectedMonth))
      .map((rm) => {
        const carried = carriedById[rm.id];
        const start = readingById[rm.id]?.start_reading ?? null;
        const fallback = fallbackById[rm.id] ?? null;
        // Replaced meter: the start reading is the new one's, the month still counts from the old one's.
        const oldFinal = readingById[rm.id]?.old_meter_final ?? null;
        const previous = carried ?? (oldFinal === null ? start : null) ?? fallback;
        const current = readingById[rm.id]?.current_reading ?? null;
        return {
          roommate_id: rm.id,
          name: rm.name,
          previous_reading: previous,
          previous_editable: carried === undefined && oldFinal === null,
          old_meter_final: oldFinal,
          start_reading: start,
          fallback_reading: fallback,
          current_reading: current,
          sub_units:
            splitById[rm.id]?.sub_units ??
            (current !== null && previous !== null
              ? oldFinal !== null
                ? oldFinal - previous + current - start
                : current - previous
              : null),
        };
      });
  }, [roommates, monthData, splitRows, selectedMonth]);

  const selectedMonthBalances = splitRows.map((r) => ({
    id: r.roommate_id,
    name: r.name,
    balance: r.balance ?? 0,
  }));

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="inline-flex self-start rounded-lg bg-slate-200/70 p-1" role="group" aria-label="Dashboard view">
            {[
              ['mine', 'My dashboard'],
              ['household', 'Household'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => switchView(key)}
                className="min-h-11 text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm"
              >
                {label}
              </button>
            ))}
          </div>
          {view === 'household' && (
            <div className="flex flex-wrap items-center gap-3">
              <MonthSelector months={months} selectedMonth={selectedMonth} onChange={selectMonth} />
              {isOwner && (
                <button
                  onClick={() => setShowNewMonth(true)}
                  disabled={!monthsLoaded || saving || deletingMonth || showNewMonth}
                  className="btn-primary min-h-11"
                >
                  New month
                </button>
              )}
              <details className="relative">
                <summary className="flex min-h-11 cursor-pointer items-center rounded-md border bg-white px-3 text-sm">
                  More actions <span aria-hidden="true" className="ml-2">?</span>
                </summary>
                <div className="absolute right-0 z-10 mt-2 grid w-48 gap-1 rounded-lg border bg-white p-2 shadow-lg">
                  <button onClick={handleExport} disabled={!monthReady || loading} className="btn-secondary min-h-11">
                    Export report
                  </button>
                  {isOwner && (
                    <>
                      <button
                        onClick={(e) => {
                          e.currentTarget.closest('details').open = false;
                          setShowImport(true);
                        }}
                        disabled={!monthsLoaded || saving || deletingMonth || showImport}
                        className="btn-secondary min-h-11"
                      >
                        Import meter report
                      </button>
                      <button
                        onClick={(e) => {
                          e.currentTarget.closest('details').open = false;
                          setConfirmDeleteMonth(true);
                        }}
                        disabled={!monthReady || loading || saving || deletingMonth}
                        className="btn-danger min-h-11"
                      >
                        Delete month
                      </button>
                    </>
                  )}
                </div>
              </details>
            </div>
          )}
        </div>

        {error && <ErrorAlert message={error} />}
        {Object.entries(loadErrors).map(([key, failure]) => failure &&
          (key === 'startup' || view === 'household' || key === 'balances') && (
            <ErrorAlert key={key} message={failure.message} onRetry={failure.retry} />
          )
        )}

        {view === 'household' && confirmDeleteMonth && selectedMonth && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <span>
              Delete <span className="font-semibold">{formatMonth(selectedMonth)}</span> and its meter readings?
              Payments stay (they belong to their dates).
              {months.some((m) => m.month > selectedMonth) &&
                (months.some((m) => m.month < selectedMonth)
                  ? ' The month after it will then start from the readings of the month before it.'
                  : ' The month after it keeps counting from the readings it starts from now.')}
            </span>
            <span className="flex gap-2">
              <button onClick={handleDeleteMonth} disabled={deletingMonth || saving} className="btn-danger">
                {deletingMonth ? 'Deleting…' : 'Delete month'}
              </button>
              <button onClick={() => setConfirmDeleteMonth(false)} className="btn-secondary">
                Cancel
              </button>
            </span>
          </div>
        )}

        {/* Stays mounted while on the Household tab, so coming back is instant. */}
        {me?.roommate && (
          <div hidden={view !== 'mine'}>
            <MyDashboard
              key={me.roommate.id}
              active={view === 'mine'}
              isOwner={isOwner}
              settlementPlan={plan}
              settlementPending={balanceLoading}
              settlementStale={Boolean(loadErrors.balances)}
              onBalancesChanged={loadBalances}
              roommates={roommates}
              onLinkChange={handleLinkChange}
              voiceEnabled={Boolean(me.voice_enabled)}
            />
          </div>
        )}

        {view === 'mine' ? (
          !me ? (
            !loadErrors.startup && <LoadingSpinner />
          ) : me.roommate ? null : (
            <LinkRoommateCard roommates={roommates} isOwner={isOwner} onLinked={handleLinkChange} />
          )
        ) : (
          <>
            {isOwner && showImport && (
              <MeterReportImport
                onImported={handleMeterImported}
                onCancel={() => setShowImport(false)}
              />
            )}

            {isOwner && !showImport && (showNewMonth || (monthsLoaded && months.length === 0)) && (
              <NewMonthForm
                months={months}
                onCreate={handleCreateMonth}
                onCancel={months.length > 0 ? () => setShowNewMonth(false) : null}
                loading={saving}
              />
            )}

            {!monthsLoaded ? (
              !loadErrors.months && <LoadingSpinner />
            ) : months.length === 0 ? (
              <div className="card">
                <h2 className="mb-1 text-lg font-semibold text-slate-900">Roommates</h2>
                <p className="mb-4 text-sm text-slate-500">
                  {isOwner
                    ? 'Add everyone who shares the bill, then create your first month above.'
                    : 'The household owner has not started a billing month yet.'}
                </p>
                <RoommatesTable
                  roommates={roommates}
                  onAdd={handleRoommateAdd}
                  onUpdate={handleRoommateUpdate}
                  onUnlink={handleUnlink}
                  invites={invites}
                  onInvite={isOwner ? handleInvite : undefined}
                  onRevokeInvite={handleRevokeInvite}
                  onMakeOwner={isOwner ? handleMakeOwner : undefined}
                  myRoommateId={myRoommateId}
                  readOnly={!isOwner}
                  loading={saving}
                />
              </div>
            ) : (
              <>
                {!monthReady ? (
                  !loadErrors.month && <MonthSkeleton />
                ) : (
                  <>
                    {summary.units_mismatch > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                        Roommates&apos; meters show{' '}
                        <span className="font-semibold">{formatNumber(summary.units_mismatch)} more units</span> than the
                        main meter, so the readings were probably taken on different dates. This month&apos;s bill is
                        split by each roommate&apos;s own units, so it still adds up to {formatMoney(summary.total_bill)};
                        the extra days are billed next month.
                      </div>
                    )}

                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
                      <SummaryCard
                        label="Main Units"
                        value={formatNumber(summary.main_units)}
                        subtext={`Start: ${formatNumber(monthData?.main_start_reading, 2)} → End: ${formatNumber(
                          monthData?.main_end_reading,
                          2
                        )}`}
                      />
                      <SummaryCard
                        label="Common Units"
                        value={formatNumber(summary.common_units)}
                        subtext={
                          summary.common_units == null
                            ? 'Main units − roommates’ units, once readings are in'
                            : summary.units_mismatch > 0
                              ? `None: roommates ${formatNumber(summary.sub_units_total)} > main ${formatNumber(summary.main_units)}`
                              : `${formatNumber(summary.main_units)} main − ${formatNumber(summary.sub_units_total)} roommates · ${formatNumber(summary.common_share)} each (${summary.active_roommates} people)`
                        }
                      />
                      <SummaryCard
                        label="Rate per Unit"
                        value={formatMoney(summary.rate_per_unit)}
                        subtext={summary.units_mismatch > 0 ? 'Monthly bill ÷ roommates’ units' : 'Monthly bill ÷ main units'}
                      />
                      <SummaryCard
                        label="Total electricity bill"
                        value={formatMoney(summary.total_bill)}
                        subtext="Includes main meter and DG"
                      />
                      <SummaryCard
                        label="DG portion"
                        value={formatMoney(summary.dg_bill)}
                        subtext="Included in the total bill"
                      />
                      <SummaryCard
                        label="Total Recharges"
                        value={formatMoney(rechargeTotals.all)}
                        subtext={`Main ${formatMoney(rechargeTotals.main)} · DG ${formatMoney(rechargeTotals.dg)} · ${recharges.length} payment${recharges.length === 1 ? '' : 's'}`}
                      />
                    </div>

                    {/* Month details form */}
                    <div className="card">
                      <h2 className="mb-4 text-lg font-semibold text-slate-900">Monthly Inputs</h2>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="flex flex-col gap-1">
                          <label htmlFor="billing-month" className="text-sm font-medium text-slate-600">Month</label>
                          <input id="billing-month" value={selectedMonthDetails?.month || ''} disabled />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor="billing-main-start" className="text-sm font-medium text-slate-600">Main Start Reading</label>
                          <input
                            id="billing-main-start"
                            inputMode="decimal"
                            type="number"
                            step="0.01"
                            min="0"
                            value={monthForm?.main_start_reading ?? ''}
                            disabled={!isOwner || saving || deletingMonth}
                            onChange={(e) => handleMonthFieldChange('main_start_reading', e.target.value)}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor="billing-main-end" className="text-sm font-medium text-slate-600">Main End Reading</label>
                          <input
                            id="billing-main-end"
                            inputMode="decimal"
                            type="number"
                            step="0.01"
                            min="0"
                            value={monthForm?.main_end_reading ?? ''}
                            disabled={!isOwner || saving || deletingMonth}
                            onChange={(e) => handleMonthFieldChange('main_end_reading', e.target.value)}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor="billing-main-bill" className="text-sm font-medium text-slate-600">
                            Monthly Bill (amount deducted)
                          </label>
                          <input
                            id="billing-main-bill"
                            inputMode="decimal"
                            type="number"
                            step="0.01"
                            min="0"
                            value={monthMeterBill ?? monthForm?.monthly_bill ?? ''}
                            disabled={!isOwner || saving || deletingMonth}
                            readOnly={monthMeterBill !== null}
                            title={monthMeterBill !== null ? 'Worked out from the prepaid meter balances' : undefined}
                            className={monthMeterBill !== null ? 'bg-slate-50' : ''}
                            onChange={(e) => handleMonthFieldChange('monthly_bill', e.target.value)}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor="billing-dg-bill" className="text-sm font-medium text-slate-600">DG Bill</label>
                          <input
                            id="billing-dg-bill"
                            inputMode="decimal"
                            type="number"
                            step="0.01"
                            min="0"
                            value={monthForm?.dg_bill ?? ''}
                            disabled={!isOwner || saving || deletingMonth}
                            onChange={(e) => handleMonthFieldChange('dg_bill', e.target.value)}
                          />
                        </div>
                      </div>
                      {/* Only once the month is loaded, so typing isn't overwritten by it. */}
                      {monthForm?.month === selectedMonth && (isOwner || hasMeterBalances) && (
                        <MeterBalanceFields
                          opening={monthForm?.meter_opening_balance}
                          recharge={monthForm?.meter_recharge}
                          closing={monthForm?.meter_closing_balance}
                          onChange={handleMonthFieldChange}
                          disabled={!isOwner || saving || deletingMonth}
                          idPrefix="month"
                          openingHint={
                            previousMonth?.meter_closing_balance != null
                              ? `${formatMoney(previousMonth.meter_closing_balance)} was ${previousMonth.month}'s closing balance`
                              : null
                          }
                        />
                      )}
                      {isOwner ? (
                        <div className="mt-4 flex items-center gap-3">
                          <button
                            onClick={saveMonthDetails}
                            disabled={saving || !monthReady || loading || deletingMonth}
                            className="btn-primary"
                          >
                            {saving ? 'Saving…' : 'Save Month Details'}
                          </button>
                          <span role="status" className="text-sm text-emerald-700">
                            {saveStatus?.area === 'details' && saveStatus.message}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-4 text-xs text-slate-500">
                          Only the household owner can change the main meter and bill amounts.
                        </p>
                      )}
                    </div>

                    {/* Readings */}
                    <div className="card">
                      <h2 className="mb-4 text-lg font-semibold text-slate-900">Meter Readings</h2>
                      {readingError && <ErrorAlert message={readingError} />}
                      <ReadingsTable
                        key={selectedMonth}
                        rows={readingRows}
                        onUpdate={handleReadingUpdate}
                        canEdit={canEdit}
                        mainUnits={summary.main_units ?? null}
                        loading={saving || deletingMonth}
                      />
                      <p role="status" className="text-sm text-emerald-700">
                        {saveStatus?.area === 'reading' && saveStatus.message}
                      </p>
                    </div>

                    {/* Recharges */}
                    <div className="card">
                      <h2 className="mb-4 text-lg font-semibold text-slate-900">Recharges / Payments</h2>
                      <RechargesTable
                        key={selectedMonth}
                        recharges={recharges}
                        roommates={roommates}
                        month={selectedMonth}
                        onSave={handleRechargeSave}
                        onDelete={handleRechargeDelete}
                        canEdit={canEdit}
                        loading={saving || deletingMonth}
                        status={saveStatus?.area === 'payment' ? saveStatus.message : ''}
                      />
                    </div>

                    {/* Bill Split */}
                    <div className="card">
                      <h2 className="mb-4 text-lg font-semibold text-slate-900">Bill Split</h2>
                      <BillSplitTable rows={splitRows} />
                    </div>
                  </>
                )}

                {/* Roommates */}
                <div className="card">
                  <h2 className="mb-4 text-lg font-semibold text-slate-900">Roommates</h2>
                  <RoommatesTable
                    roommates={roommates}
                    onAdd={handleRoommateAdd}
                    onUpdate={handleRoommateUpdate}
                    onUnlink={handleUnlink}
                    invites={invites}
                    onInvite={isOwner ? handleInvite : undefined}
                    onRevokeInvite={handleRevokeInvite}
                    onMakeOwner={isOwner ? handleMakeOwner : undefined}
                    myRoommateId={myRoommateId}
                    readOnly={!isOwner}
                    loading={saving}
                  />
                </div>

                {/* Everything so far, per roommate */}
                <div className="card">
                  <h2 className="mb-1 text-lg font-semibold text-slate-900">Totals to date</h2>
                  <p className="mb-4 text-sm text-slate-500">
                    What each roommate has recharged, the units they used and what&apos;s left, across all months.
                  </p>
                  <TotalsTable balances={history} months={months} />
                </div>

                {/* Balances */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="card">
                    <h2 className="mb-4 text-lg font-semibold text-slate-900">
                      Selected Month Balances
                    </h2>
                    {selectedMonthBalances.length > 0 ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {selectedMonthBalances.map((b) => (
                          <BalanceCard key={b.id} name={b.name} balance={b.balance} />
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">No balance data for this month.</p>
                    )}
                  </div>

                  <div className="card">
                    <h2 className="mb-4 text-lg font-semibold text-slate-900">Balances to Date</h2>
                    {history.length > 0 ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {history.map((h) => (
                          <BalanceCard
                            key={h.roommate_id || h.id}
                            name={h.name}
                            balance={h.balance}
                            detail={`Main ${formatMoney(h.main_balance)} · DG ${formatMoney(h.dg_balance)}${
                              h.settled_cumulative > 0
                                ? ` · paid back ${formatMoney(h.settled_cumulative)}`
                                : h.settled_cumulative < 0
                                  ? ` · received ${formatMoney(-h.settled_cumulative)}`
                                  : ''
                            }`}
                          />
                        ))}
                      </div>
                    ) : plan ? (
                      <p className="text-sm text-slate-500">No running balances yet.</p>
                    ) : balanceLoading && (
                      <p role="status" className="text-sm text-slate-500">Loading balances…</p>
                    )}
                  </div>
                </div>

                <SettleUpCard
                  plan={plan}
                  pending={balanceLoading || saving || deletingMonth}
                  stale={Boolean(loadErrors.balances)}
                  myId={myRoommateId}
                  isOwner={isOwner}
                  onRefresh={loadBalances}
                  onChanged={loadBalances}
                />
              </>
            )}
            {isOwner && household && (
              <DeleteHouseholdCard household={household} onDeleted={onHouseholdDeleted} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default App;
