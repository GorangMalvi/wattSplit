import { formatMonth } from '../format';

function MonthSelector({ months, selectedMonth, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor="month-select" className="text-sm font-medium text-slate-600">
        Month
      </label>
      <select
        id="month-select"
        value={selectedMonth || ''}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 min-w-[8rem]"
      >
        <option value="" disabled>
          Select a month
        </option>
        {months.map((m) => (
          <option key={m.month} value={m.month}>
            {formatMonth(m.month)}
          </option>
        ))}
      </select>
    </div>
  );
}

export default MonthSelector;
