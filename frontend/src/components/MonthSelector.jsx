import { Label } from '@/components/ui';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { formatMonth } from '../format';

function MonthSelector({ months, selectedMonth, onChange, className }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <Label htmlFor="month-select">
        Month
      </Label>
      <Select
        id="month-select"
        value={selectedMonth}
        onValueChange={onChange}
        placeholder="Select a month"
        disabled={months.length === 0}
        className="flex-1 sm:w-36 sm:flex-none"
        options={months.map(({ month }) => ({ value: month, label: formatMonth(month) }))}
      />
    </div>
  );
}

export default MonthSelector;
