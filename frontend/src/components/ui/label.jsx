import * as LabelPrimitive from '@radix-ui/react-label';
import { renderPrimitive } from '@/lib/render-primitive';

export function Label(props) {
  return renderPrimitive(
    LabelPrimitive.Root,
    'text-sm font-medium leading-snug text-foreground',
    { 'data-slot': 'label', ...props }
  );
}
