import { useState } from 'react';
import { formatMoney, formatMonth, today } from '../format';
import MeterBadge, { METERS } from './MeterBadge';

// canEdit(roommateId): whether this user may add/change that roommate's payments.
function RechargesTable({ recharges, roommates, month, onSave, onDelete, loading, status, canEdit = () => true }) {
  const editable = roommates.filter((rm) => canEdit(rm.id));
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

  return (
    <div className="space-y-4">
      {editable.length > 0 && (
        <form onSubmit={addNew} className="rounded-lg bg-slate-50 p-3 sm:p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a payment</h3>
          <fieldset disabled={loading} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Date
              <input name="date" type="date" required value={newRecharge.date} onChange={updateNew} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Roommate
              <select name="roommate_id" required value={newRecharge.roommate_id} onChange={updateNew}>
                <option value="" disabled>Select roommate</option>
                {editable.map((rm) => <option key={rm.id} value={rm.id}>{rm.name}</option>)}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Amount (?)
              <input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal"
                     required value={newRecharge.amount} onChange={updateNew} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Meter
              <select name="meter" value={newRecharge.meter} onChange={updateNew}>
                {METERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Notes (optional)
              <input name="notes" value={newRecharge.notes} onChange={updateNew} />
            </label>
            <button type="submit" className="btn-primary min-h-11 self-end">
              Add payment
            </button>
          </fieldset>
          {newRecharge.date && !newRecharge.date.startsWith(month) && (
            <p className="mt-2 text-sm text-slate-600">
              This payment will appear under {formatMonth(newRecharge.date.slice(0, 7))}.
            </p>
          )}
        </form>
      )}
      <p role="status" className={status ? 'text-sm text-emerald-700' : 'sr-only'}>{status}</p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Roommate</th>
              <th className="text-right">Amount</th>
              <th>Meter</th>
              <th>Notes</th>
              <th className="text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {recharges.map((r) =>
              isEditing(r.id) ? (
                <tr key={r.id} className="bg-indigo-50/50">
                  <td>
                    <input
                      type="date"
                      disabled={loading}
                      aria-label="Payment date"
                      value={editing.date}
                      onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      disabled={loading}
                      aria-label="Roommate"
                      value={editing.roommate_id}
                      onChange={(e) => setEditing({ ...editing, roommate_id: e.target.value })}
                    >
                      <option value="" disabled>
                        Select
                      </option>
                      {editable.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      inputMode="decimal"
                      aria-label="Amount (?)"
                      disabled={loading}
                      step="0.01"
                      min="0"
                      value={editing.amount}
                      onChange={(e) => setEditing({ ...editing, amount: e.target.value })}
                      className="w-28 text-right"
                    />
                  </td>
                  <td>
                    <select
                      aria-label="Meter"
                      disabled={loading}
                      value={editing.meter || 'main'}
                      onChange={(e) => setEditing({ ...editing, meter: e.target.value })}
                    >
                      {METERS.map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="text"
                      aria-label="Payment notes"
                      disabled={loading}
                      value={editing.notes || ''}
                      onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                      className="w-full"
                    />
                  </td>
                  <td className="text-center">
                    <button onClick={commitEdit} disabled={loading} className="btn-primary mr-2 min-h-11 text-xs">
                      Save
                    </button>
                    <button onClick={cancelEdit} disabled={loading} className="btn-secondary min-h-11 text-xs">
                      Cancel
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={r.id}>
                  <td>{r.date}</td>
                  <td className="font-medium">{roommateName(r.roommate_id)}</td>
                  <td className="text-right tabular-nums">
                    {formatMoney(r.amount)}
                  </td>
                  <td>
                    <MeterBadge meter={r.meter} />
                  </td>
                  <td className="text-slate-500">{r.notes || '-'}</td>
                  <td className="text-center">
                    {canEdit(r.roommate_id) && (
                      <>
                        <button
                          onClick={() => startEdit(r)}
                          disabled={loading}
                          className="btn-secondary mr-2 text-xs"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => onDelete(r.id)}
                          disabled={loading}
                          className="btn-danger text-xs"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              )
            )}

            {recharges.length === 0 && (
              <tr><td colSpan={6} className="text-center">No payments for this month.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default RechargesTable;
