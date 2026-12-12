import { FormField } from '@/components/molecules';
import { Button, Card, Input } from '@/components/ui';
import { formatMoney, formatMonth, formatNumber } from '../format';
import MeterBalanceFields from './MeterBalanceFields';

const billingFields = [
  ['main_start_reading', 'Main start reading', formatNumber],
  ['main_end_reading', 'Main end reading', formatNumber],
  ['monthly_bill', 'Monthly bill (amount deducted)', formatMoney],
  ['dg_bill', 'DG bill', formatMoney],
];

const prepaidFields = [
  ['meter_opening_balance', 'Opening balance', formatMoney],
  ['meter_recharge', 'Meter recharge', formatMoney],
  ['meter_closing_balance', 'Closing balance', formatMoney],
];

function MonthDetailsCard({
  month, isOwner, disabled, saving, meterTotal, openingHint, closeLabel,
  onChange, onSave, onClose, savedMessage,
}) {
  const hasBalances = prepaidFields.some(([field]) => month[field] != null && month[field] !== '');
  const visibleFields = hasBalances ? [...billingFields, ...prepaidFields] : billingFields;

  return (
    <Card asChild>
      <section aria-labelledby="month-details-title">
        <h2 id="month-details-title" className="mb-4 text-lg font-semibold">
          {isOwner ? 'Edit month' : 'Month details'} · {formatMonth(month.month)}
        </h2>
        {isOwner ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {billingFields.map(([field, label]) => {
                const calculated = field === 'monthly_bill' && meterTotal !== null;
                return (
                  <FormField key={field} label={label}>
                    <Input
                      id={`billing-${field}`}
                      inputMode="decimal"
                      type="number"
                      step="0.01"
                      min="0"
                      value={calculated ? meterTotal : month[field] ?? ''}
                      disabled={disabled}
                      readOnly={calculated}
                      title={calculated ? 'Worked out from the prepaid meter balances' : undefined}
                      className={calculated ? 'bg-background' : undefined}
                      onChange={(event) => onChange(field, event.target.value)}
                    />
                  </FormField>
                );
              })}
            </div>
            <MeterBalanceFields
              opening={month.meter_opening_balance}
              recharge={month.meter_recharge}
              closing={month.meter_closing_balance}
              onChange={onChange}
              disabled={disabled}
              idPrefix="month"
              openingHint={openingHint}
            />
          </>
        ) : (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {visibleFields.map(([field, label, format]) => (
              <div key={field}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{format(month[field])}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {isOwner && (
            <Button onClick={onSave} disabled={disabled}>
              {saving ? 'Saving…' : 'Save month details'}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={isOwner && disabled}>{closeLabel}</Button>
          {isOwner && <span role="status" className="text-sm text-success">{savedMessage}</span>}
        </div>
      </section>
    </Card>
  );
}

export default MonthDetailsCard;
