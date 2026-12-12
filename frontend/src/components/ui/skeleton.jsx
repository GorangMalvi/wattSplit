import { renderPrimitive } from '@/lib/render-primitive';

export function Skeleton(props) {
  return renderPrimitive(
    'div',
    'rounded-md bg-primary/10 motion-safe:animate-pulse',
    { 'data-slot': 'skeleton', 'aria-hidden': true, ...props }
  );
}
