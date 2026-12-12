import { renderPrimitive } from '@/lib/render-primitive';

export function Card(props) {
  return renderPrimitive(
    'div',
    'min-w-0 rounded-lg border border-border bg-card p-card text-card-foreground shadow-sm',
    { 'data-slot': 'card', ...props }
  );
}
