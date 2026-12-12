import { Badge } from '@/components/ui';

// Which meter a payment went to: the main grid meter or the DG (generator).
export const METERS = [
  ['main', 'Main meter'],
  ['dg', 'DG'],
];

function MeterBadge({ meter }) {
  const dg = meter === 'dg';
  return <Badge variant={dg ? 'warning' : 'info'}>{dg ? 'DG' : 'Main'}</Badge>;
}

export default MeterBadge;
