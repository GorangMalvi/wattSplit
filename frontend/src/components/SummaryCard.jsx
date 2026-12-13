import { Card } from '@/components/ui';

function SummaryCard({ label, value, subtext }) {
  return (
    <Card className="flex flex-col">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 text-xl font-bold text-foreground sm:text-2xl">{value}</span>
      {/* Two to a row on phones: long explanations stop after two lines (full text on hover). */}
      {subtext && (
        <span title={subtext} className="mt-1 line-clamp-2 text-xs text-muted-foreground sm:line-clamp-none">
          {subtext}
        </span>
      )}
    </Card>
  );
}

export default SummaryCard;
