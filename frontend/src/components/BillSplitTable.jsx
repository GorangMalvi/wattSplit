import {
  Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableLabel, TableRow,
} from '@/components/ui';

function formatMoney(value) {
  if (value === undefined || value === null) return '-';
  return `₹${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatNumber(value, digits = 2) {
  if (value === undefined || value === null) return '-';
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function BillSplitTable({ rows }) {
  return (
    <TableContainer>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Roommate</TableHead>
            <TableHead className="text-right">Sub Units</TableHead>
            <TableHead className="text-right">Common Share</TableHead>
            <TableHead className="text-right">Total Units</TableHead>
            <TableHead className="text-right">Energy Charge</TableHead>
            <TableHead className="text-right">DG Share</TableHead>
            <TableHead className="text-right">Total Bill</TableHead>
            <TableHead className="text-right">Recharges</TableHead>
            <TableHead className="text-right">Balance</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const balance = row.balance ?? 0;
            const balanceClass =
              balance > 0 ? 'text-destructive' : balance < 0 ? 'text-success' : 'text-foreground';

            return (
              <TableRow key={row.roommate_id}>
                <TableCell className="font-medium"><TableLabel>{row.name}</TableLabel></TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.sub_units)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.common_share)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.total_units)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(row.energy_charge)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(row.dg_share)}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">
                  {formatMoney(row.total_bill)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(row.recharges)}</TableCell>
                <TableCell className={`text-right tabular-nums font-semibold ${balanceClass}`}>
                  {formatMoney(balance)}
                </TableCell>
              </TableRow>
            );
          })}
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={9} className="py-6 text-center text-muted-foreground">
                No data available for this month.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default BillSplitTable;
