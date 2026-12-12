import { cva } from 'class-variance-authority';
import { renderPrimitive } from '@/lib/render-primitive';

const alertVariants = cva('relative w-full rounded-lg border px-4 py-3 text-sm', {
  variants: {
    variant: {
      default: 'border-border bg-card text-card-foreground',
      destructive: 'border-destructive/20 bg-destructive/5 text-destructive',
      success: 'border-success/20 bg-success/5 text-success',
      warning: 'border-warning/25 bg-warning/5 text-warning',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Alert({ as = 'div', variant, role = 'alert', ...props }) {
  return renderPrimitive(as, alertVariants({ variant }), { 'data-slot': 'alert', role, ...props });
}

export function AlertDescription(props) {
  return renderPrimitive('div', 'leading-relaxed', { 'data-slot': 'alert-description', ...props });
}
