import {
  Table, TableBody, TableCell, TableContainer, TableFooter, TableHead, TableHeader, TableLabel, TableRow,
} from '@/components/ui';
import { formatMoney, formatMonth, formatNumber } from '../format';

// Everything so far, per roommate: what they recharged, the units they used
// (own meter + share of common), what that cost, and what's left over.
// balances: /api/history rows. months: to show what's left in the meter.
function TotalsTable({ balances, months }) {
  if (balances.length === 0) {
    return <p className="text-sm text-muted-foreground">Totals show up after the first month is billed.</p>;
  }
  // Left over = recharged − billed (± settle-up payments): positive is money left, negative is due.
  const left = (b) => -b.balance;
  const sum = (key) => balances.reduce((total, b) => total + (Number(b[key]) || 0), 0);
  const totalLeft = balances.reduce((total, b) => total + left(b), 0);
  // The latest month with a closing balance (months may come in any order).
  const lastMeter = months
    .filter((m) => m.meter_closing_balance != null)
    .sort((a, b) => a.month.localeCompare(b.month))
    .at(-1);

  const leftCell = (amount) => (
    <span className={amount > 0.004 ? 'text-success' : amount < -0.004 ? 'text-destructive' : ''}>
      {formatMoney(Math.abs(amount))}
      <span className="ml-1 text-xs font-normal">{amount > 0.004 ? 'left' : amount < -0.004 ? 'due' : ''}</span>
    </span>
  );

  return (
    <div>
      <TableContainer>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Roommate</TableHead>
              <TableHead className="text-right">Recharged</TableHead>
              <TableHead className="text-right">Units used</TableHead>
              <TableHead className="text-right">Bill</TableHead>
              <TableHead className="text-right">Balance left</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {balances.map((b) => (
              <TableRow key={b.roommate_id}>
                <TableCell className="font-medium"><TableLabel>{b.name}</TableLabel></TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(b.total_recharges_cumulative)}
                  {b.dg_recharges_cumulative > 0 && (
                    <span className="block text-xs text-muted-foreground">DG {formatMoney(b.dg_recharges_cumulative)}</span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatNumber(b.units_cumulative)}
                  <span className="block text-xs text-muted-foreground">
                    own {formatNumber(b.own_units_cumulative)}
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(b.total_bill_cumulative)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {leftCell(left(b))}
                  {b.settled_cumulative !== 0 && b.settled_cumulative != null && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {b.settled_cumulative > 0 ? 'paid back' : 'received'} {formatMoney(Math.abs(b.settled_cumulative))}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter className="border-t-2 border-input bg-background">
            <TableRow>
              <TableCell className="font-semibold">Total</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{formatMoney(sum('total_recharges_cumulative'))}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{formatNumber(sum('units_cumulative'))}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{formatMoney(sum('total_bill_cumulative'))}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{leftCell(totalLeft)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </TableContainer>
      {lastMeter && (
        <p className="mt-3 text-sm text-muted-foreground">
          In the meter after {formatMonth(lastMeter.month)}:{' '}
          <span className="font-medium text-foreground">{formatMoney(lastMeter.meter_closing_balance)}</span>
          {' '}(its closing balance). With every recharge recorded, the total left over matches this, plus anything
          recharged since.
        </p>
      )}
    </div>
  );
}

export default TotalsTable;
