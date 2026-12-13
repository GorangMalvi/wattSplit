import { Button, Input, Label } from '@/components/ui';
import { useState } from 'react';
import { formatNumber } from '../format';

const num = (text) => {
  const n = parseFloat(text);
  return Number.isNaN(n) || n < 0 ? null : n;
};

// "Meter replaced?": the old meter's last reading, the new one's start and its
// month-end reading, saved together. The month is then billed
// (old last − previous) + (end − new start).
//
// previous: what the old meter counts from. current, start, oldFinal: as saved.
// typedEnd: a month-end reading typed but not saved yet.
// onSave(fields) resolves to true once saved.
function MeterReplacement({ name, previous, current, start, oldFinal, typedEnd, onSave, disabled = false }) {
  const [draft, setDraft] = useState(null); // null: closed
  const replaced = oldFinal !== null && oldFinal !== undefined;

  if (!replaced && (previous === null || previous === undefined)) return null; // a first reading: just a start reading

  if (!draft) {
    const open = () =>
      setDraft({
        oldLast: replaced ? String(oldFinal) : '',
        newStart: replaced ? String(start) : '',
        end: String(typedEnd ?? current ?? ''),
        isNew: replaced && start === 0,
      });
    return (
      <div className="text-xs text-muted-foreground">
        {replaced && `Meter replaced: old ended ${formatNumber(oldFinal)}, new started ${formatNumber(start)} · `}
        {/* Rarely needed, so it stays quiet: small grey text rather than a bright link. */}
        <Button variant="link" size="sm"
          type="button"
          onClick={open}
          disabled={disabled}
          aria-label={replaced ? `Edit ${name} meter replacement` : `${name} meter replaced`}
          className="h-8 min-h-0 px-0 py-0 font-normal text-muted-foreground underline decoration-muted-foreground/40 hover:text-foreground"
        >
          {replaced ? 'Edit' : 'Meter replaced?'}
        </Button>
      </div>
    );
  }

  const [oldLast, newStart, end] = [draft.oldLast, draft.newStart, draft.end].map(num);
  const filled = oldLast !== null && newStart !== null && end !== null;
  const problem = !filled
    ? null
    : oldLast < previous
      ? `The old meter can't end below ${formatNumber(previous)}.`
      : end < newStart
        ? "The new meter can't end below where it started."
        : null;
  const ready = filled && !problem && (newStart !== 0 || draft.isNew);

  const save = async (fields) => {
    if (await onSave(fields)) setDraft(null);
  };
  const field = (key, label) => (
    <Label className="flex items-center justify-between gap-2">
      {label}
      <Input
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        aria-label={`${name} ${label.toLowerCase()}`}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        className="w-28 text-right"
      />
    </Label>
  );

  return (
    <div className="w-full max-w-xs space-y-2 rounded-md border border-border bg-background p-3 text-left">
      <p className="text-xs font-semibold text-foreground">Meter replaced this month</p>
      {field('oldLast', 'Old meter, last reading')}
      {field('newStart', 'New meter, start')}
      {field('end', 'New meter, month end')}
      {newStart === 0 && (
        <Label className="flex items-center gap-2 text-warning">
          <Input type="checkbox" checked={draft.isNew} onChange={(e) => setDraft({ ...draft, isNew: e.target.checked })} />
          The new meter really starts at 0
        </Label>
      )}
      {problem ? (
        <p className="text-xs text-destructive">{problem}</p>
      ) : (
        filled && (
          <p className="text-xs text-muted-foreground">
            {formatNumber(oldLast - previous)} on the old meter + {formatNumber(end - newStart)} on the new one ={' '}
            <span className="font-semibold">{formatNumber(oldLast - previous + end - newStart)} units</span>
          </p>
        )
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm"
          type="button"
          disabled={disabled || !ready}
          onClick={() =>
            save({
              old_meter_final: oldLast,
              start_reading: newStart,
              current_reading: end,
              ...(newStart === 0 && { new_meter: true }),
            })
          }
        >
          Save replacement
        </Button>
        {replaced && (
          <Button variant="destructive" size="sm"
            type="button"
            disabled={disabled}
            // The new meter's reading means nothing on the old one, so it's cleared when it's lower.
            onClick={() => save({ old_meter_final: null, ...(current < previous && { current_reading: null }) })}
          >
            It wasn&apos;t replaced
          </Button>
        )}
        <Button variant="secondary" size="sm" type="button" onClick={() => setDraft(null)}>
          Back
        </Button>
      </div>
    </div>
  );
}

export default MeterReplacement;
