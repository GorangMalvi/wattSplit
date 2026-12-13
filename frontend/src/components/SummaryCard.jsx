import { Card } from '@/components/ui';

function SummaryCard({ label, value, subtext }) {
  return (
    <Card className="flex flex-col">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <span className="mt-1 text-xl font-bold tabular-nums text-foreground sm:text-2xl">{value}</span>
      {subtext && <span className="mt-1 text-xs leading-snug text-muted-foreground">{subtext}</span>}
    </Card>
  );
}

export default SummaryCard;
