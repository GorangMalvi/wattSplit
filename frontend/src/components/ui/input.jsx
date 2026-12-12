import { renderPrimitive } from '@/lib/render-primitive';
import { controlFocus, controlSurface } from './control-styles';

export function Input({ type, ...props }) {
  const appearance = type === 'checkbox'
    ? 'size-4 shrink-0 rounded-sm accent-primary disabled:cursor-not-allowed disabled:opacity-50'
    : [controlSurface, 'w-full placeholder:text-muted-foreground',
      'file:mr-2 file:border-0 file:bg-transparent file:py-2 file:text-sm file:font-medium file:text-primary'];
  return renderPrimitive('input', [controlFocus, appearance], { 'data-slot': 'input', type, ...props });
}
