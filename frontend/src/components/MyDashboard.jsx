import { FormField } from '@/components/molecules';
import {
  Button, Card, Input, Label, Skeleton, Table, TableBody, TableCell,
  TableContainer, TableHead, TableHeader, TableRow,
} from '@/components/ui';
import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/select';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useHouseholdApi } from '../householdApi';
import { formatMoney, formatMonth, formatNumber, today } from '../format';
import BalanceCard from './BalanceCard';
import ErrorAlert from './ErrorAlert';
import MeterBadge, { METERS } from './MeterBadge';
import MeterReplacement from './MeterReplacement';
import SettleUpCard from './SettleUpCard';
import SummaryCard from './SummaryCard';
import VoicePaymentButton, { canRecord } from './VoicePaymentButton';

// First visit: "which roommate are you?"
function LinkRoommateCard({ roommates, isOwner = false, onLinked }) {
  const { linkMyRoommate } = useHouseholdApi();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const available = roommates.filter((r) => !r.linked);

  const link = async (payload) => {
    setSaving(true);
    setError(null);
    try {
      onLinked(await linkMyRoommate(payload));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Card className="mx-auto max-w-xl">
      <h2 className="text-lg font-semibold text-foreground">Which roommate are you?</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        Link your login to your name to see your own usage and bills, and to submit your meter
        reading and payments.
      </p>
      {error && <ErrorAlert message={error} />}
      {!isOwner && available.length > 0 && (
        <p className="mb-5 rounded-md border border-primary/15 bg-accent px-3 py-2 text-sm text-primary">
          Already listed ({available.map((r) => r.name).join(', ')})? Ask the household owner to invite you by
          email, then open the link. Only add yourself below if your name isn&apos;t there.
        </p>
      )}
      {isOwner && available.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {available.map((r) => (
            <Button variant="secondary"
              key={r.id}
              onClick={() => link({ roommate_id: r.id })}
              disabled={saving}
            >
              I'm {r.name}
            </Button>
          ))}
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) link({ name: name.trim() });
        }}
      >
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor="self-name">
            {available.length > 0 ? 'Not listed? Add yourself' : 'Add yourself as a roommate'}
          </Label>
          <Input
            id="self-name"
            maxLength={80}
            placeholder="Your name"
            value={name}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={saving || !name.trim()}>
          Add me
        </Button>
      </form>
    </Card>
  );
}

// Months a roommate can enter a reading for, newest first: the ones they take
// part in, plus any that already have one of their readings.
const readingMonths = (months) =>
  [...months]
    .filter((m) => m.is_active || m.current_reading !== null || m.start_reading !== null)
    .reverse();

const parseReading = (text) => {
  const n = parseFloat(text);
  return Number.isNaN(n) || n < 0 ? null : n;
};

// month/onMonthChange: controlled by the dashboard so "Edit" in the history
// table can pick the month. When there's no reading last month (e.g. your first
// month) the start reading is asked for too, instead of counting the whole meter.
function ReadingForm({ months, month, onMonthChange: setMonth, roommateId, onSaved }) {
  const { updateReading } = useHouseholdApi();
  const options = useMemo(() => readingMonths(months), [months]);
  const selected = options.find((m) => m.month === month);
  const [value, setValue] = useState('');
  const [startValue, setStartValue] = useState('');
  const [newMeter, setNewMeter] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedMessage, setSavedMessage] = useState('');

  const stored = selected?.current_reading ?? '';
  const storedStart = selected?.start_reading ?? '';
  useEffect(() => {
    setValue(stored);
    setStartValue(storedStart);
    setNewMeter(false);
    setError(null);
  }, [month, stored, storedStart]);

  if (options.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No billing months yet. The household owner starts each month.
      </p>
    );
  }

  const askStart = Boolean(selected?.previous_editable);
  const reading = parseReading(value);
  const startReading = askStart ? parseReading(startValue) : null;
  const fallback = selected?.fallback_reading ?? null; // last known reading, used without a start
  const previous = askStart ? (startReading ?? fallback) : selected?.previous_reading;
  const oldFinal = selected?.old_meter_final ?? null; // replaced this month: reading is on the new meter
  const replaced = oldFinal !== null;
  const tooLow =
    reading !== null && previous != null && reading < (replaced ? selected.start_reading : previous);
  const units =
    reading === null || previous == null
      ? null
      : replaced
        ? oldFinal - previous + reading - selected.start_reading
        : reading - previous;

  // Only what changed: the month-end reading and/or the start reading (blank clears it).
  const changes = {};
  if (reading !== null && reading !== selected?.current_reading) changes.current_reading = reading;
  if (askStart) {
    if (startReading !== null && startReading !== selected?.start_reading) changes.start_reading = startReading;
    if (startValue === '' && selected?.start_reading != null) changes.start_reading = null;
  }
  const startMissing = changes.current_reading !== undefined && previous == null;
  const startIsZero = changes.start_reading === 0;
  if (startIsZero && newMeter) changes.new_meter = true;
  const canSave = Object.keys(changes).length > 0 && !startMissing && (!startIsZero || newMeter);

  const save = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setSavedMessage('');
    setError(null);
    try {
      await updateReading(month, roommateId, changes);
      setSavedMessage(`Reading saved for ${formatMonth(month)}`);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const saveReplacement = async (fields) => {
    setSaving(true);
    setError(null);
    setSavedMessage('');
    try {
      await updateReading(month, roommateId, fields);
      setSavedMessage(`Reading saved for ${formatMonth(month)}`);
      onSaved();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // The replacement form sits outside this one: Enter in it mustn't submit the reading.
  return (
    <div className="space-y-3">
      <form onSubmit={save} className="space-y-3">
        {error && <ErrorAlert message={error} />}
        <div className={`grid grid-cols-1 gap-3 ${askStart ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <FormField label="Month">
            <Select
              id="reading-month"
              value={month}
              onValueChange={setMonth}
              options={options.map((m) => ({
                value: m.month,
                label: formatMonth(m.month) + (m.current_reading === null ? ' (reading due)' : ''),
              }))}
            />
          </FormField>
          {askStart && (
            <FormField label="Start reading">
              <Input
                id="reading-start"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="Meter at month start"
                value={startValue}
                onChange={(e) => setStartValue(e.target.value)}
              />
            </FormField>
          )}
          <FormField label={replaced ? 'New meter reading' : askStart ? 'End reading' : 'Meter reading'}>
            <Input
              id="reading-value"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              placeholder="e.g. 1234.5"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </FormField>
        </div>
        <p className="text-sm text-muted-foreground">
          {askStart ? (
            previous == null ? (
              <>No reading last month: enter your meter at the start of this month.</>
            ) : startReading === null ? (
              <>
                No reading last month, so counting from your last known reading:{' '}
                <span className="font-medium">{formatNumber(previous)}</span>
              </>
            ) : (
              <>
                Start of month: <span className="font-medium">{formatNumber(previous)}</span>
              </>
            )
          ) : (
            <>
              Last reading: <span className="font-medium">{formatNumber(previous)}</span>
            </>
          )}
          {units !== null && (previous != null || !askStart) && (
            <>
              {' '}
              · Units this month:{' '}
              <span className={`font-medium ${tooLow ? 'text-destructive' : 'text-foreground'}`}>
                {formatNumber(units)}
              </span>
            </>
          )}
        </p>
        {startMissing && (
          <p className="text-sm text-warning">
            Enter the start reading too: what your meter showed at the start of the month, or when you moved in.
          </p>
        )}
        {startIsZero && (
          <Label className="flex items-center gap-2 text-warning">
            <Checkbox checked={newMeter} onCheckedChange={setNewMeter} />
            This is a brand-new meter that starts at 0
          </Label>
        )}
        {tooLow && (
          <p className="text-sm text-destructive">
            This is lower than the start of the month. Check the meter before saving.
            {!replaced && ' If it was changed, use “Meter replaced?” below.'}
          </p>
        )}
        <Button type="submit" disabled={saving || !canSave}>
          {saving ? 'Saving…' : selected?.current_reading === null ? 'Submit reading' : 'Update reading'}
        </Button>
        <p role="status" className="min-h-5 text-sm text-success">{savedMessage}</p>
      </form>
      <MeterReplacement
        key={month}
        name="Your"
        previous={previous}
        current={selected?.current_reading ?? null}
        start={selected?.start_reading ?? null}
        oldFinal={oldFinal}
        typedEnd={reading}
        disabled={saving}
        onSave={saveReplacement}
      />
    </div>
  );
}

// voiceEnabled: the server can understand spoken payments ("Say it" fills the
// form; the person still checks it and taps Add payment). biggestPayment: the
// largest payment so far, to flag amounts far above it (speech-to-text can
// hear "do hazaar" as 20000, and typos happen).
function PaymentForm({ roommateId, onSaved, voiceEnabled = false, biggestPayment = 0 }) {
  const { createRecharge } = useHouseholdApi();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [meter, setMeter] = useState('main');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [heard, setHeard] = useState(null); // the last voice draft
  const value = parseFloat(amount);
  const unusualAbove = biggestPayment > 0 ? biggestPayment * 3 : 10000;
  const unusual = !Number.isNaN(value) && value > unusualAbove;

  const fillFromVoice = (draft) => {
    setHeard(draft);
    setError(null);
    if (draft.amount !== null) setAmount(String(draft.amount));
    setDate(draft.date);
    setMeter(draft.meter);
  };
  // Fields voice filled in get a highlight until the payment is saved.
  const voiceHighlight = (filled) => (heard && filled ? 'bg-accent' : '');

  const save = async (e) => {
    e.preventDefault();
    if (Number.isNaN(value) || value <= 0) return;
    setSaving(true);
    setSavedMessage('');
    setError(null);
    try {
      await createRecharge({ date, roommate_id: roommateId, amount: value, notes, meter });
      setSavedMessage(`Payment of ${formatMoney(value)} saved`);
      setAmount('');
      setNotes('');
      setHeard(null);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      {error && <ErrorAlert message={error} />}
      {voiceEnabled && canRecord() && <VoicePaymentButton onDraft={fillFromVoice} disabled={saving} />}
      {heard && (
        <div className="rounded-md border border-warning/25 bg-warning/5 px-3 py-2 text-sm text-warning">
          <p>
            Heard: <span className="italic">“{heard.transcript}”</span>
          </p>
          <p className="mt-1 text-xs text-warning">
            {heard.amount === null
              ? 'Couldn’t find an amount: type it in below.'
              : 'Check the amount, date and meter, then tap Add payment.'}
            {!heard.date_said && ' No date heard, so it’s set to today.'}
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Date">
          <Input
            id="pay-date"
            type="date"
            value={date}
            className={voiceHighlight(heard?.date_said)}
            onChange={(e) => setDate(e.target.value)}
          />
        </FormField>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pay-amount">
            Amount (₹)
          </Label>
          <Input
            id="pay-amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            placeholder="0.00"
            value={amount}
            className={voiceHighlight(heard?.amount !== null)}
            onChange={(e) => setAmount(e.target.value)}
          />
          {unusual && (
            <p className="text-xs text-warning">
              {biggestPayment > 0
                ? `Much more than your biggest payment so far (${formatMoney(biggestPayment)}). Check the amount.`
                : 'That’s a large amount. Check it before saving.'}
            </p>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Meter">
          <Select
            id="pay-meter"
            value={meter}
            className={voiceHighlight(heard?.meter_said)}
            onValueChange={setMeter}
            options={METERS.map(([value, label]) => ({ value, label }))}
          />
        </FormField>
        <FormField label="Note (optional)">
          <Input
            id="pay-notes"
            maxLength={500}
            placeholder="e.g. UPI to owner"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
      </div>
      <Button
        type="submit"
        disabled={saving || !date || Number.isNaN(value) || value <= 0}
      >
        {saving ? 'Saving…' : 'Add payment'}
      </Button>
      <p role="status" className="min-h-5 text-sm text-success">{savedMessage}</p>
    </form>
  );
}

// Units per month: own meter plus the share of common units.
function UsageChart({ months }) {
  const bars = months.filter((m) => m.billed || m.sub_units !== null);
  if (bars.length === 0) {
    return <p className="text-sm text-muted-foreground">Your usage shows up here after your first reading.</p>;
  }
  const units = (m) => (m.billed ? m.total_units : m.sub_units) || 0;
  const max = Math.max(...bars.map(units), 1);
  return (
    <div className="overflow-x-auto">
      <div className="flex h-52 min-w-max items-end gap-3 pb-1">
        {bars.map((m) => (
          <div key={m.month} className="flex w-12 flex-col items-center gap-1">
            <span className="text-xs tabular-nums text-muted-foreground">{formatNumber(units(m), 0)}</span>
            <div
              className={`w-8 rounded-t-md ${m.billed ? 'bg-primary/85' : 'bg-primary/30'}`}
              style={{ height: `${Math.max((units(m) / max) * 140, 2)}px` }}
              title={
                m.billed
                  ? `${formatNumber(m.sub_units)} own + ${formatNumber(m.common_share)} common units`
                  : 'Bill not split yet'
              }
            />
            <span className="text-xs text-muted-foreground">{formatMonth(m.month)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// active: the tab is showing. Each time it's shown again the data refreshes in
// the background (the Household tab may have changed it) without a spinner.
function MyDashboard({
  active = true, voiceEnabled = false,
  settlementPlan, settlementPending, settlementStale, onBalancesChanged,
}) {
  const { deleteReading, deleteRecharge, getMyDashboard, getMyPayments } = useHouseholdApi();
  const [dash, setDash] = useState(null);
  const [error, setError] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [readingMonth, setReadingMonth] = useState(null);
  const [confirmDeleteReading, setConfirmDeleteReading] = useState(null);
  const readingHeading = useRef(null);
  const dashboardRequest = useRef(null);
  const pageRequest = useRef(null);
  const [paymentHistory, setPaymentHistory] = useState({ rows: [], cursor: null });
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState(null);
  const [refreshError, setRefreshError] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    dashboardRequest.current?.abort();
    const request = new AbortController();
    dashboardRequest.current = request;
    setRefreshError(null);
    try {
      const result = await getMyDashboard(request.signal);
      if (request.signal.aborted) return;
      pageRequest.current?.abort();
      setLoadingPage(false);
      setPageError(null);
      setPaymentHistory({ rows: result.recharges, cursor: result.next_payment_cursor });
      setDash(result);
    } catch (err) {
      if (!request.signal.aborted) setRefreshError(err.message);
    }
  };

  useEffect(() => {
    if (active) void load();
    return () => {
      dashboardRequest.current?.abort();
      pageRequest.current?.abort();
      pageRequest.current = null;
      setLoadingPage(false);
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadOlderPayments = async () => {
    if (!paymentHistory.cursor || pageRequest.current || deleting) return;
    const request = new AbortController();
    pageRequest.current = request;
    setLoadingPage(true);
    setPageError(null);
    try {
      const page = await getMyPayments(paymentHistory.cursor, request.signal);
      if (request.signal.aborted) return;
      setPaymentHistory(({ rows }) => ({
        rows: [...rows, ...page.rows],
        cursor: page.next_cursor,
      }));
    } catch (err) {
      if (!request.signal.aborted) setPageError(err.message);
    } finally {
      if (pageRequest.current === request) {
        pageRequest.current = null;
        setLoadingPage(false);
      }
    }
  };

  const refreshAfterChange = () => Promise.all([load(), onBalancesChanged()]);

  const removePayment = async (id) => {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteRecharge(id);
      setConfirmDelete(null);
      setPaymentHistory((prev) => ({ ...prev, rows: prev.rows.filter((row) => row.id !== id) }));
      await refreshAfterChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const editReading = (month) => {
    setReadingMonth(month);
    readingHeading.current?.focus({ preventScroll: true });
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    readingHeading.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  };

  const removeReading = async (month) => {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteReading(month, dash.roommate.id);
      setConfirmDeleteReading(null);
      await refreshAfterChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (refreshError && !dash) return <ErrorAlert message={refreshError} onRetry={load} />;
  if (!dash) {
    // Grey blocks in the shape of the dashboard while it loads.
    return (
      <div role="status" className="space-y-section">
        <span className="sr-only">Loading your dashboard</span>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-24 rounded-lg" />)}
        </div>
        <Skeleton className="h-48 rounded-lg" />
      </div>
    );
  }

  const { roommate, months } = dash;
  const billed = months.filter((m) => m.billed);
  const latest = billed[billed.length - 1];
  const avgUnits = billed.length
    ? billed.reduce((sum, m) => sum + m.total_units, 0) / billed.length
    : null;
  // Skip months from before joining (or after leaving) that have nothing in them.
  const history = [...months]
    .filter((m) => m.is_active || m.current_reading !== null || m.recharges > 0 || m.billed)
    .reverse();
  const payments = paymentHistory.rows;
  const options = readingMonths(months);
  // Default to the newest month; keep the user's pick while it's still valid.
  const formMonth = options.some((m) => m.month === readingMonth)
    ? readingMonth
    : options[0]?.month || '';

  const readingActions = (month) => {
    if (confirmDeleteReading === month.month) {
      return (
        <div className="flex flex-wrap items-center gap-2 py-2">
          <span className="text-sm">Delete reading?</span>
          <Button variant="destructive" onClick={() => removeReading(month.month)} disabled={deleting}>Delete</Button>
          <Button variant="secondary" onClick={() => setConfirmDeleteReading(null)} disabled={deleting}>Keep</Button>
        </div>
      );
    }

    const hasReading = month.current_reading !== null;
    if (!hasReading && !month.is_active) return null;
    return (
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => editReading(month.month)}>
          {hasReading ? 'Edit reading' : 'Add reading'}
        </Button>
        {hasReading && (
          <Button variant="destructive" onClick={() => setConfirmDeleteReading(month.month)}>
            Delete reading
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-section">
      <div>
        <h2 className="truncate text-xl font-bold text-foreground" title={roommate.name}>Hi, {roommate.name}</h2>
        <p className="text-sm text-muted-foreground">Your electricity usage, bills and payments.</p>
      </div>

      <nav aria-label="Dashboard actions" className="grid grid-cols-2 gap-2 sm:flex">
        <Button asChild className="px-3 text-center">
          <a href="#submit-reading">Submit reading</a>
        </Button>
        <Button asChild variant="secondary" className="px-3 text-center">
          <a href="#add-payment">Add payment</a>
        </Button>
      </nav>
      {error && <ErrorAlert message={error} />}
      {refreshError && <ErrorAlert message={`Could not refresh the dashboard. ${refreshError}`} onRetry={load} />}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <BalanceCard name="Balance to date" balance={dash.balance} />
        <SummaryCard
          label={latest ? `Bill · ${formatMonth(latest.month)}` : 'Latest bill'}
          value={formatMoney(latest?.total_bill)}
          subtext={
            latest
              ? `${formatNumber(latest.sub_units)} own + ${formatNumber(latest.common_share)} common units @ ${formatMoney(latest.rate_per_unit)}`
              : 'No bill yet'
          }
        />
        <SummaryCard
          label="Average usage"
          value={avgUnits === null ? '—' : `${formatNumber(avgUnits, 0)} units`}
          subtext={`Per month, over ${billed.length} month${billed.length === 1 ? '' : 's'}`}
        />
        <SummaryCard
          label="Paid so far"
          value={formatMoney(dash.total_recharges_cumulative)}
          subtext={`Billed so far: ${formatMoney(dash.total_bill_cumulative)}`}
        />
      </div>

      <SettleUpCard
        personal
        myId={roommate.id}
        plan={settlementPlan}
        pending={settlementPending}
        stale={settlementStale}
        onRefresh={onBalancesChanged}
        onChanged={refreshAfterChange}
      />

      <Card>
        <h3 className="mb-1 text-lg font-semibold text-foreground">By meter</h3>
        <p className="mb-4 text-sm text-muted-foreground">
          Main meter: your energy charge vs your main payments. DG: your share of the DG bill vs
          your DG payments.
        </p>
        <TableContainer>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Meter</TableHead>
                <TableHead className="text-right">Billed so far</TableHead>
                <TableHead className="text-right">Paid so far</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                ['main', dash.main_bill_cumulative, dash.main_recharges_cumulative, dash.main_balance],
                ['dg', dash.dg_bill_cumulative, dash.dg_recharges_cumulative, dash.dg_balance],
              ].map(([meter, billedSoFar, paidSoFar, balance]) => (
                <TableRow key={meter}>
                  <TableCell>
                    <MeterBadge meter={meter} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(billedSoFar)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(paidSoFar)}</TableCell>
                  <TableCell
                    className={`text-right font-medium tabular-nums ${
                      balance > 0 ? 'text-destructive' : balance < 0 ? 'text-success' : ''
                    }`}
                  >
                    {formatMoney(balance)}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      {balance > 0 ? 'owed' : balance < 0 ? 'credit' : ''}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h3 id="submit-reading" tabIndex={-1} ref={readingHeading}
              className="mb-4 scroll-mt-4 text-lg font-semibold text-foreground">Submit meter reading</h3>
          <ReadingForm
            months={months}
            month={formMonth}
            onMonthChange={setReadingMonth}
            roommateId={roommate.id}
            onSaved={refreshAfterChange}
          />
        </Card>
        <Card>
          <h3 id="add-payment" tabIndex={-1} className="mb-4 scroll-mt-4 text-lg font-semibold text-foreground">Add a payment</h3>
          <PaymentForm
            roommateId={roommate.id}
            onSaved={refreshAfterChange}
            voiceEnabled={voiceEnabled && active}
            biggestPayment={dash.biggest_payment}
          />
        </Card>
      </div>

      <Card>
        <h3 className="mb-4 text-lg font-semibold text-foreground">Units per month</h3>
        <UsageChart months={months} />
      </Card>

      <Card>
        <h3 className="mb-4 text-lg font-semibold text-foreground">Monthly history</h3>
        {history.length === 0 && <p className="text-sm text-muted-foreground md:hidden">No months yet.</p>}
        <ul className="divide-y md:hidden">
          {history.map((month) => (
            <li key={month.month}>
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
                  {formatMonth(month.month)} ? {month.billed
                    ? `Balance ${formatMoney(month.balance)}`
                    : 'Bill pending'}
                </summary>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 pb-3 text-sm">
                  <dt>Reading</dt><dd>{formatNumber(month.current_reading)}</dd>
                  <dt>Own units</dt><dd>{formatNumber(month.sub_units)}</dd>
                  <dt>Common units</dt><dd>{formatNumber(month.common_share)}</dd>
                  <dt>Bill</dt><dd>{formatMoney(month.total_bill)}</dd>
                  <dt>Paid</dt><dd>{formatMoney(month.recharges)}</dd>
                </dl>
                <div className="pb-3">{readingActions(month)}</div>
              </details>
            </li>
          ))}
        </ul>
        <TableContainer className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Reading</TableHead>
                <TableHead className="text-right">Own units</TableHead>
                <TableHead className="text-right">Common units</TableHead>
                <TableHead className="text-right">Bill</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead className="text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="font-medium">{formatMonth(m.month)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.current_reading === null ? (
                      <span className={m.is_active ? 'text-warning' : 'text-muted-foreground'}>
                        {m.is_active ? 'Due' : '—'}
                      </span>
                    ) : (
                      formatNumber(m.current_reading)
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(m.sub_units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(m.common_share)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.billed ? formatMoney(m.total_bill) : <span className="text-muted-foreground">Pending</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(m.recharges)}
                    {m.recharges_dg > 0 && (
                      <span className="block text-xs text-muted-foreground">
                        Main {formatMoney(m.recharges_main)} · DG {formatMoney(m.recharges_dg)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    className={`text-right font-medium tabular-nums ${
                      m.balance > 0 ? 'text-destructive' : m.balance < 0 ? 'text-success' : ''
                    }`}
                  >
                    {formatMoney(m.balance)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-center">
                    {readingActions(m)}
                  </TableCell>
                </TableRow>
              ))}
              {history.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-6 text-center text-muted-foreground">
                    No months yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Card>
        <h3 className="mb-4 text-lg font-semibold text-foreground">My payments</h3>
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium tabular-nums text-foreground">
                    {formatMoney(p.amount)}
                    <MeterBadge meter={p.meter} />
                  </p>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    <time dateTime={p.date} className="whitespace-nowrap">{p.date}</time>
                    {p.notes ? ` · ${p.notes}` : ''}
                  </p>
                </div>
                {confirmDelete === p.id ? (
                  <div className="flex gap-2">
                    <Button variant="destructive" size="sm" onClick={() => removePayment(p.id)} disabled={deleting}>
                      Delete
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(null)} disabled={deleting}>
                      Keep
                    </Button>
                  </div>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(p.id)} disabled={deleting}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {pageError && <ErrorAlert message={pageError} />}
        {paymentHistory.cursor && (
          <Button variant="secondary" className="mt-3" onClick={loadOlderPayments}
                  disabled={loadingPage || deleting}>
            {loadingPage ? 'Loading payments?' : 'Show older payments'}
          </Button>
        )}
      </Card>
    </div>
  );
}

export { LinkRoommateCard };
export default MyDashboard;
