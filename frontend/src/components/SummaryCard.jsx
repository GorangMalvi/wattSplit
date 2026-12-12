import { Card } from '@/components/ui';

function SummaryCard({ label, value, subtext }) {
  return (
    <Card className="flex flex-col">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 text-2xl font-bold text-foreground">{value}</span>
      {subtext && <span className="mt-1 text-xs text-muted-foreground">{subtext}</span>}
    </Card>
  );
}

export default SummaryCard;
