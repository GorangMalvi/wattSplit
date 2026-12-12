import { cva } from 'class-variance-authority';
import { renderPrimitive } from '@/lib/render-primitive';

const typographyVariants = cva('', {
  variants: {
    variant: {
      body: 'text-sm',
      emphasis: 'font-semibold',
      'page-title': 'text-base font-bold text-primary',
      'page-heading': 'text-xl font-bold',
      'section-heading': 'text-lg font-semibold',
    },
    tone: {
      muted: 'text-muted-foreground',
      destructive: 'text-destructive',
    },
  },
  defaultVariants: { variant: 'body' },
});

export function Typography({ as = 'span', variant, tone, ...props }) {
  return renderPrimitive(as, typographyVariants({ variant, tone }), {
    'data-slot': 'typography',
    ...props,
  });
}
