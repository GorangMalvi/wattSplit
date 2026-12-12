import {
  Button, Card, Input, Table, TableBody, TableCell, TableContainer, TableHead,
  TableHeader, TableRow,
} from '@/components/ui';
import { useState } from 'react';
import { useHouseholdApi } from '../householdApi';
import { formatMoney, formatMonth, formatNumber } from '../format';
import ErrorAlert from './ErrorAlert';

// Owner: upload the meter provider's Monthly Consumption Report, preview the
// months it contains, then import them (main meter readings + amount deducted).
function MeterReportImport({ onImported, onCancel }) {
  const { uploadMeterReport } = useHouseholdApi();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const choose = async (e) => {
    const picked = e.target.files?.[0];
    setFile(picked || null);
    setPreview(null);
    setError(null);
    if (!picked) return;
    setBusy(true);
    try {
      setPreview(await uploadMeterReport(picked, { dryRun: true }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const importNow = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await uploadMeterReport(file, { dryRun: false });
      onImported(result.months);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const months = preview?.months || [];
  const updates = months.filter((m) => m.exists).length;

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Import meter report</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload the prepaid meter's <span className="font-medium">Monthly Consumption Report</span>{' '}
          (.xlsx). For each month it fills in the main meter readings and the bill:{' '}
          <span className="font-medium">opening balance + recharge − closing balance</span>, i.e.
          everything the meter deducted (energy, duty, fixed charges, VCAP, rebates). The rate per
          unit is that amount ÷ units. Sub-meter readings stay as they are.
        </p>
      </div>

      <Input
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={choose}
        disabled={busy}
        className="block w-full text-sm"
        aria-label="Meter report file"
      />

      {error && <ErrorAlert message={error} />}
      {busy && !preview && <p className="text-sm text-muted-foreground">Reading the report…</p>}

      {preview && (
        <>
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Main meter</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Opening bal.</TableHead>
                  <TableHead className="text-right">Recharge</TableHead>
                  <TableHead className="text-right">Closing bal.</TableHead>
                  <TableHead className="text-right">Deducted (bill)</TableHead>
                  <TableHead className="text-right">Rate / unit</TableHead>
                  <TableHead>In app</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.map((m) => (
                  <TableRow key={m.month}>
                    <TableCell className="font-medium">{formatMonth(m.month)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(m.main_start_reading)} → {formatNumber(m.main_end_reading)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(m.units)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(m.meter_opening_balance)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(m.meter_recharge)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(m.meter_closing_balance)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatMoney(m.monthly_bill)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(m.rate_per_unit)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {m.exists ? `Update (bill was ${formatMoney(m.current_bill)})` : 'New month'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <p className="text-sm text-muted-foreground">
            {months.length} month{months.length === 1 ? '' : 's'}: {months.length - updates} new,{' '}
            {updates} updated. DG bills and notes you entered are kept.
          </p>
        </>
      )}

      <div className="flex gap-3">
        <Button onClick={importNow} disabled={busy || !preview}>
          {busy && preview
            ? 'Importing…'
            : preview
              ? `Import ${months.length} month${months.length === 1 ? '' : 's'}`
              : 'Import'}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy && Boolean(preview)}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

export default MeterReportImport;
