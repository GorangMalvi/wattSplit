import { FormField } from '@/components/molecules';
import {
  Button, Input, Table, TableBody, TableCell, TableContainer, TableHead,
  TableHeader, TableLabel, TableRow,
} from '@/components/ui';
import { Select } from '@/components/ui/select';
import { useState } from 'react';
import { formatMoney, formatMonth, today } from '../format';
import useNarrowScreen from '../useNarrowScreen';
import MeterBadge, { METERS } from './MeterBadge';

const meterOptions = METERS.map(([value, label]) => ({ value, label }));

// canEdit(roommateId): whether this user may add/change that roommate's payments.
function RechargesTable({ recharges, roommates, month, onSave, onDelete, loading, status, canEdit = () => true }) {
  const narrow = useNarrowScreen();
  const editable = roommates.filter((rm) => canEdit(rm.id));
  const roommateOptions = editable.map(({ id, name }) => ({ value: id, label: name }));
  // With a single choice (a member's own roommate) there's nothing to pick.
  const defaultRoommate = editable.length === 1 ? editable[0].id : '';
  const currentDate = today();
  const defaultDate = currentDate.startsWith(month) ? currentDate : '';
  const emptyRecharge = (meter) => ({
    date: defaultDate,
    roommate_id: defaultRoommate,
    amount: '',
    notes: '',
    meter,
  });
  const [newRecharge, setNewRecharge] = useState(() => emptyRecharge('main'));

  const [editing, setEditing] = useState({});

  const roommateName = (id) => roommates.find((r) => r.id === id)?.name || 'Unknown';

  const startEdit = (recharge) => {
    setEditing({
      ...recharge,
      amount: recharge.amount?.toString() ?? '',
    });
  };

  const cancelEdit = () => setEditing({});

  const commitEdit = async () => {
    const amount = Number(editing.amount);
    if (loading || !editing.date || !editing.roommate_id || !Number.isFinite(amount) || amount <= 0) return;
    if (await onSave({ ...editing, amount })) setEditing({});
  };

  const updateNew = (e) => {
    const { name, value } = e.target;
    setNewRecharge((prev) => ({ ...prev, [name]: value }));
  };

  const addNew = async (e) => {
    e.preventDefault();
    const amount = Number(newRecharge.amount);
    if (loading || !newRecharge.roommate_id || !Number.isFinite(amount) || amount <= 0) return;
    if (await onSave({ ...newRecharge, amount })) setNewRecharge(emptyRecharge(newRecharge.meter));
  };

  const isEditing = (id) => editing.id === id;

  // The edit controls, shared by the table row (laptops) and the card (phones).
  const editDate = (className) => (
    <Input
      type="date"
      disabled={loading}
      aria-label="Payment date"
      value={editing.date}
      onChange={(e) => setEditing({ ...editing, date: e.target.value })}
      className={className}
    />
  );
  const editRoommate = (className) => (
    <Select
      disabled={loading}
      aria-label="Roommate"
      value={editing.roommate_id}
      className={className}
      options={roommateOptions}
      onValueChange={(roommate_id) => setEditing((prev) => ({ ...prev, roommate_id }))}
    />
  );
  const editAmount = (className) => (
    <Input
      type="number"
      inputMode="decimal"
      aria-label="Amount (₹)"
      disabled={loading}
      step="0.01"
      min="0"
      value={editing.amount}
      onChange={(e) => setEditing({ ...editing, amount: e.target.value })}
      className={className}
    />
  );
  const editMeter = (className) => (
    <Select
      aria-label="Meter"
      disabled={loading}
      value={editing.meter || 'main'}
      className={className}
      options={meterOptions}
      onValueChange={(meter) => setEditing((prev) => ({ ...prev, meter }))}
    />
  );
  const editNotes = (className) => (
    <Input
      type="text"
      aria-label="Payment notes"
      maxLength={500}
      disabled={loading}
      value={editing.notes || ''}
      onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
      className={className}
    />
  );
  const editActions = (
    <>
      <Button size="sm" onClick={commitEdit} disabled={loading} className="mr-2">
        Save
      </Button>
      <Button variant="secondary" size="sm" onClick={cancelEdit} disabled={loading}>
        Cancel
      </Button>
    </>
  );
  const rowActions = (r) =>
    canEdit(r.roommate_id) && (
      <>
        <Button variant="secondary" size="sm"
          onClick={() => startEdit(r)}
          disabled={loading}
          className="mr-2"
        >
          Edit
        </Button>
        <Button variant="destructive" size="sm"
          onClick={() => onDelete(r.id)}
          disabled={loading}
        >
          Delete
        </Button>
      </>
    );

  // Phones: one row per payment instead of a six-column table that scrolls sideways.
  const cards = (
    <ul className="divide-y divide-border">
      {recharges.map((r) =>
        isEditing(r.id) ? (
          <li key={r.id} className="space-y-3 rounded-lg bg-accent/50 p-3">
            <FormField label="Date">{editDate('w-full')}</FormField>
            <FormField label="Roommate">{editRoommate('w-full')}</FormField>
            <FormField label="Amount (₹)">{editAmount('w-full')}</FormField>
            <FormField label="Meter">{editMeter('w-full')}</FormField>
            <FormField label="Notes">{editNotes('w-full')}</FormField>
            <div>{editActions}</div>
          </li>
        ) : (
          <li key={r.id} className="py-3 first:pt-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate font-medium text-foreground">{roommateName(r.roommate_id)}</span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">{formatMoney(r.amount)}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="whitespace-nowrap">{r.date}</span>
              <MeterBadge meter={r.meter} />
              {r.notes && <span className="[overflow-wrap:anywhere]">{r.notes}</span>}
            </div>
            {canEdit(r.roommate_id) && <div className="mt-2">{rowActions(r)}</div>}
          </li>
        )
      )}
      {recharges.length === 0 && (
        <li className="py-4 text-center text-sm text-muted-foreground">No payments for this month.</li>
      )}
    </ul>
  );

  return (
    <div className="space-y-4">
      {editable.length > 0 && (
        <form onSubmit={addNew} className="rounded-lg bg-background p-3 sm:p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a payment</h3>
          <fieldset disabled={loading} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Date">
              <Input name="date" type="date" required value={newRecharge.date} onChange={updateNew} />
            </FormField>
            <FormField label="Roommate">
              <Select
                name="roommate_id"
                required
                disabled={loading}
                value={newRecharge.roommate_id}
                placeholder="Select roommate"
                options={roommateOptions}
                onValueChange={(roommate_id) => setNewRecharge((prev) => ({ ...prev, roommate_id }))}
              />
            </FormField>
            <FormField label="Amount (₹)">
              <Input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal"
                     required value={newRecharge.amount} onChange={updateNew} />
            </FormField>
            <FormField label="Meter">
              <Select
                name="meter"
                disabled={loading}
                value={newRecharge.meter}
                options={meterOptions}
                onValueChange={(meter) => setNewRecharge((prev) => ({ ...prev, meter }))}
              />
            </FormField>
            <FormField label="Notes (optional)">
              <Input name="notes" maxLength={500} value={newRecharge.notes} onChange={updateNew} />
            </FormField>
            <Button type="submit" className="self-end">
              Add payment
            </Button>
          </fieldset>
          {newRecharge.date && !newRecharge.date.startsWith(month) && (
            <p className="mt-2 text-sm text-muted-foreground">
              This payment will appear under {formatMonth(newRecharge.date.slice(0, 7))}.
            </p>
          )}
        </form>
      )}
      <p role="status" className={status ? 'text-sm text-success' : 'sr-only'}>{status}</p>
      {narrow ? cards : (
      <TableContainer>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Roommate</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Meter</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead className="text-center">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recharges.map((r) =>
              isEditing(r.id) ? (
                <TableRow key={r.id} className="bg-accent/50">
                  <TableCell>{editDate()}</TableCell>
                  <TableCell>{editRoommate('w-36')}</TableCell>
                  <TableCell>{editAmount('w-28 text-right')}</TableCell>
                  <TableCell>{editMeter('w-28')}</TableCell>
                  <TableCell>{editNotes('w-full')}</TableCell>
                  <TableCell className="text-center">{editActions}</TableCell>
                </TableRow>
              ) : (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{r.date}</TableCell>
                  <TableCell className="font-medium"><TableLabel>{roommateName(r.roommate_id)}</TableLabel></TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(r.amount)}
                  </TableCell>
                  <TableCell>
                    <MeterBadge meter={r.meter} />
                  </TableCell>
                  <TableCell className="min-w-28 text-muted-foreground [overflow-wrap:anywhere]">{r.notes || '-'}</TableCell>
                  <TableCell className="text-center">{rowActions(r)}</TableCell>
                </TableRow>
              )
            )}

            {recharges.length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-center">No payments for this month.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      )}
    </div>
  );
}

export default RechargesTable;
