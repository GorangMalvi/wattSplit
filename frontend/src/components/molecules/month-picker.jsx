import { Button } from '@/components/ui';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatMonth, today } from '@/format';
import { useState } from 'react';

const monthLabels = Array.from({ length: 12 }, (_, index) =>
  new Date(2000, index, 1).toLocaleString(undefined, { month: 'short' })
);

export function MonthPicker({ value, onValueChange, placeholder = 'Choose month', clearable = false, label, ...props }) {
  const currentMonth = today().slice(0, 7);
  const yearOf = (month) => Number(month.slice(0, 4));
  const [year, setYear] = useState(() => yearOf(value || currentMonth));
  const selected = value ? formatMonth(value) : placeholder;

  return (
    <Popover onOpenChange={(open) => { if (open) setYear(yearOf(value || currentMonth)); }}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="w-full justify-between gap-2 whitespace-nowrap px-3"
          aria-label={label ? `${label}: ${selected}` : undefined}
          {...props}
        >
          <span className="min-w-0 truncate">{selected}</span>
          <span aria-hidden="true" className="mb-0.5 me-0.5 size-1.5 shrink-0 rotate-45 border-b border-e border-current text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={label ?? 'Choose month'} className="w-64 space-y-2">
        <div className="flex items-center justify-between">
          <Button variant="ghost" className="size-control p-0" disabled={year <= 1} onClick={() => setYear(year - 1)} aria-label="Previous year">
            <span aria-hidden="true" className="size-2 rotate-45 border-b border-s border-current" />
          </Button>
          <span className="font-semibold tabular-nums" aria-live="polite">{year}</span>
          <Button variant="ghost" className="size-control p-0" disabled={year >= 9999} onClick={() => setYear(year + 1)} aria-label="Next year">
            <span aria-hidden="true" className="size-2 rotate-45 border-e border-t border-current" />
          </Button>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {monthLabels.map((month, index) => {
            const choice = `${String(year).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}`;
            return (
              <PopoverClose key={month} asChild>
                <Button
                  variant={choice === value ? 'secondary' : 'ghost'}
                  className="px-1"
                  aria-pressed={choice === value}
                  aria-current={choice === currentMonth ? 'date' : undefined}
                  onClick={() => onValueChange(choice)}
                >
                  {month}
                </Button>
              </PopoverClose>
            );
          })}
        </div>
        <div className="flex items-center justify-end gap-1 border-t border-border pt-1">
          {clearable && value && (
            <PopoverClose asChild>
              <Button size="sm" variant="ghost" className="me-auto" onClick={() => onValueChange('')}>Clear</Button>
            </PopoverClose>
          )}
          <PopoverClose asChild>
            <Button size="sm" variant="ghost" onClick={() => onValueChange(currentMonth)}>This month</Button>
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}
