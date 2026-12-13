import {
  Button, Input, Table, TableBody, TableCell, TableContainer, TableFooter, TableHead,
  TableHeader, TableLabel, TableRow,
} from '@/components/ui';
import { useState } from 'react';
import useNarrowScreen from '../useNarrowScreen';
import MeterReplacement from './MeterReplacement';

const fmt = (v) => (v === null || v === undefined ? '-' : v.toLocaleString(undefined, { maximumFractionDigits: 2 }));

// rows: { roommate_id, name, previous_reading, previous_editable, start_reading,
//         fallback_reading, current_reading, sub_units }. previous_editable: no
// reading last month, so the start reading can be typed in (saved as
// start_reading); left blank, units count from fallback_reading (last known).
// old_meter_final: set when the meter was replaced that month (MeterReplacement).
// onUpdate(roommateId, { current_reading } | { start_reading }); null clears.
// canEdit(roommateId): whether this user may change that roommate's readings.
// mainUnits: the main meter's units this month, for the total row (optional).
function ReadingsTable({ rows, onUpdate, loading, canEdit = () => true, mainUnits = null }) {
  const narrow = useNarrowScreen();
  const counted = rows.filter((r) => r.sub_units !== null && r.sub_units !== undefined);
  const totalUnits = counted.reduce((sum, r) => sum + r.sub_units, 0);
  const [drafts, setDrafts] = useState({});
  const key = (roommateId, field) => `${roommateId}:${field}`;

  const handleChange = (roommateId, field, value) => {
    setDrafts((prev) => ({ ...prev, [key(roommateId, field)]: value }));
  };

  const draftOf = (row, field) => drafts[key(row.roommate_id, field)];
  const endDraft = (row) => {
    const numeric = parseFloat(draftOf(row, 'current_reading'));
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : undefined;
  };
  const clearDrafts = (row, ...fields) =>
    setDrafts((prev) => {
      const next = { ...prev };
      for (const field of fields) {
        const draftKey = key(row.roommate_id, field);
        if (next[draftKey] === drafts[draftKey]) delete next[draftKey];
      }
      return next;
    });

  // A first reading has nothing to count from until a start reading is given.
  const needsStart = (row) => row.previous_editable && row.start_reading === null && row.fallback_reading === null;
  const endHeld = (row) => {
    const typed = endDraft(row);
    return needsStart(row) && typed !== undefined && typed !== row.current_reading;
  };
  // A start of 0 is only right for a brand-new meter, so it's asked about.
  const zeroTyped = (row) => row.start_reading !== 0 && parseFloat(draftOf(row, 'start_reading')) === 0;

  const saveFields = async (row, fields, ...savedDrafts) => {
    if (loading || !(await onUpdate(row.roommate_id, fields))) return false;
    clearDrafts(row, ...savedDrafts);
    return true;
  };

  const saveStart = (row, start, extra = {}) => {
    const fields = { start_reading: start, ...extra };
    if (endHeld(row)) {
      fields.current_reading = endDraft(row);
      return saveFields(row, fields, 'start_reading', 'current_reading');
    }
    return saveFields(row, fields, 'start_reading');
  };

  const handleBlur = (row, field) => {
    const value = draftOf(row, field);
    if (value === undefined || loading) return;
    if (value.trim() === '') {
      if (row[field] == null) clearDrafts(row, field);
      else void saveFields(row, { [field]: null }, field);
      return;
    }
    const numeric = parseFloat(value);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric === row[field]) {
      clearDrafts(row, field);
      return;
    }
    if (field === 'start_reading') {
      if (numeric !== 0) void saveStart(row, numeric);
      return;
    }
    if (needsStart(row)) return; // held until the start reading is in
    void saveFields(row, { [field]: numeric }, field);
  };

  const input = (row, field, placeholder, className = 'w-32 text-right') => {
    const k = key(row.roommate_id, field);
    return (
      <Input
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        aria-label={`${row.name} ${field === 'start_reading' ? 'start' : 'current'} reading`}
        placeholder={placeholder}
        value={drafts[k] !== undefined ? drafts[k] : row[field] ?? ''}
        disabled={loading}
        onChange={(e) => handleChange(row.roommate_id, field, e.target.value)}
        onBlur={(e) => {
          if (!e.currentTarget.validity.badInput) handleBlur(row, field);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className={className}
      />
    );
  };

  // Where the month starts: last month's reading, or (none last month) a start reading to type in.
  // align: 'end' in the table's right-aligned column, 'start' in a phone card.
  const previousView = (row, editable, align) => {
    const items = align === 'end' ? 'items-end' : 'items-start';
    const justify = align === 'end' ? 'justify-end' : 'justify-start';
    if (!(row.previous_editable && editable)) {
      return (
        <span
          className="tabular-nums"
          title={
            !row.previous_editable
              ? "Last month's reading"
              : row.start_reading === null
                ? 'Last known reading'
                : 'Start reading'
          }
        >
          {fmt(row.previous_reading)}
        </span>
      );
    }
    return (
      <div className={`flex flex-col gap-1 ${items}`}>
        {input(row, 'start_reading', 'Start', align === 'end' ? 'w-32 text-right' : 'w-full')}
        {zeroTyped(row) ? (
          <span className={`flex flex-wrap items-center gap-1 text-xs text-warning ${justify}`}>
            Is this a brand-new meter?
            <Button variant="secondary" size="sm"
              onClick={() => saveStart(row, 0, { new_meter: true })}
              disabled={loading}
              className="px-2"
            >
              Yes, it starts at 0
            </Button>
            <Button variant="secondary" size="sm"
              onClick={() => clearDrafts(row, 'start_reading')}
              className="px-2"
            >
              No
            </Button>
          </span>
        ) : endHeld(row) ? (
          <span className="text-xs text-warning">
            Not saved yet: enter what the meter showed at the start, or on moving in
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">
            No reading last month
            {row.start_reading === null &&
              row.fallback_reading !== null &&
              `, counting from ${fmt(row.fallback_reading)}`}
          </span>
        )}
      </div>
    );
  };

  // A replacement needs an earlier reading of the old meter: not offered on someone's first reading
  // (the backend refuses it there too).
  const replacement = (row) => row.old_meter_final === null && row.previous_editable && row.fallback_reading === null ? null : (
    <MeterReplacement
      name={row.name}
      previous={row.previous_reading}
      current={row.current_reading}
      start={row.start_reading}
      oldFinal={row.old_meter_final}
      typedEnd={endDraft(row)}
      disabled={loading}
      onSave={(fields) => saveFields(row, fields, 'start_reading', 'current_reading')}
    />
  );

  const readOnlyCurrent = (row) => (
    <span className="tabular-nums">
      {fmt(row.current_reading)}
      {row.old_meter_final !== null && (
        <span className="block text-xs text-muted-foreground">Meter replaced</span>
      )}
    </span>
  );

  const totalsNote = (
    <>
      {counted.length < rows.length && `${counted.length} of ${rows.length} roommates have readings`}
      {mainUnits !== null && counted.length > 0 && (
        <span className="ml-3">
          Main meter {fmt(mainUnits)} · Common {fmt(mainUnits - totalUnits)}
        </span>
      )}
    </>
  );

  // Phones: one compact row per roommate (name and previous reading beside the current-reading box),
  // so the inputs aren't cut off by a sideways-scrolling table. A start reading to type in gets
  // the roomier two-column layout.
  if (narrow) {
    return (
      <div className="space-y-3">
        <div className="divide-y divide-border">
          {rows.map((row) => {
            const editable = canEdit(row.roommate_id);
            const units = (
              <>
                <span className="font-semibold tabular-nums text-foreground">{fmt(row.sub_units)}</span> units
              </>
            );
            return (
              <section key={row.roommate_id} aria-label={`${row.name} readings`} className="py-3 first:pt-0">
                {row.previous_editable && editable ? (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="min-w-0 truncate font-medium text-foreground">{row.name}</h3>
                      <span className="shrink-0 text-sm text-muted-foreground">{units}</span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Start</span>
                        {previousView(row, editable, 'start')}
                      </div>
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Current</span>
                        {input(row, 'current_reading', undefined, 'w-full')}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-medium text-foreground">{row.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        Previous {previousView(row, false, 'start')} · {units}
                      </p>
                    </div>
                    <div className="w-32 shrink-0 text-right">
                      {editable ? input(row, 'current_reading', 'Current', 'w-full text-right') : readOnlyCurrent(row)}
                    </div>
                  </div>
                )}
                {editable && replacement(row)}
              </section>
            );
          })}
        </div>
        {rows.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">No active roommates for this month.</p>
        )}
        {rows.length > 0 && (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg bg-muted/50 px-3 py-2">
            <span className="text-sm font-semibold text-foreground">
              Total {counted.length ? fmt(totalUnits) : '-'} units
            </span>
            <span className="text-xs text-muted-foreground">{totalsNote}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <TableContainer>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Roommate</TableHead>
            <TableHead className="text-right">Previous Reading</TableHead>
            <TableHead className="text-right">Current Reading</TableHead>
            <TableHead className="text-right">Units Used</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const editable = canEdit(row.roommate_id);
            return (
              <TableRow key={row.roommate_id}>
                <TableCell className="font-medium"><TableLabel>{row.name}</TableLabel></TableCell>
                <TableCell className="text-right">{previousView(row, editable, 'end')}</TableCell>
                <TableCell className="text-right">
                  {editable ? (
                    // "Meter replaced?" beside the input rather than under it, so rows stay one line tall.
                    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      {replacement(row)}
                      {input(row, 'current_reading')}
                    </div>
                  ) : (
                    readOnlyCurrent(row)
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{fmt(row.sub_units)}</TableCell>
              </TableRow>
            );
          })}
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                No active roommates for this month.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
        {rows.length > 0 && (
          <TableFooter className="border-t-2 border-border bg-background">
            <TableRow>
              <TableCell className="font-semibold text-foreground">Total</TableCell>
              <TableCell colSpan={2} className="text-right text-xs text-muted-foreground">
                {totalsNote}
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums text-foreground">
                {counted.length ? fmt(totalUnits) : '-'}
              </TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </TableContainer>
  );
}

export default ReadingsTable;
