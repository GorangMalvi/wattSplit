import { Badge, Card } from '@/components/ui';
import { formatMoney } from '../format';

// detail: optional extra line under the label (e.g. per-meter balances).
function BalanceCard({ name, balance, detail }) {
  const isPositive = balance > 0;
  const isNegative = balance < 0;
  const colorClass = isPositive
    ? 'bg-destructive/5 text-destructive border-destructive/25'
    : isNegative
    ? 'bg-success/5 text-success border-success/25'
    : 'bg-background text-foreground border-border';

  const label = isPositive ? 'Owes' : isNegative ? 'Credit' : 'Settled';
  const variant = isPositive ? 'destructive' : isNegative ? 'success' : 'secondary';

  return (
    <Card className={colorClass}>
      <p className="text-sm font-medium">{name}</p>
      <p className="mt-1 text-xl font-bold tabular-nums">
        {formatMoney(Math.abs(balance))}
      </p>
      <Badge className="mt-2" variant={variant}>{label}</Badge>
      {detail && <p className="mt-1 text-xs opacity-80">{detail}</p>}
    </Card>
  );
}

export default BalanceCard;
