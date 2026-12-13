import { cva } from 'class-variance-authority';
import { renderPrimitive } from '@/lib/render-primitive';
import { controlFocus } from './control-styles';

// Adapted from the shadcn/ui New York registry for Tailwind 3.
const buttonVariants = cva(
  // Shrinks slightly while pressed (not with reduced motion), so taps feel answered.
  'inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition duration-150 '
    + 'motion-safe:active:scale-[0.97] '
    + 'disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 '
    + controlFocus,
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/75',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input bg-card text-foreground hover:bg-accent',
        ghost: 'text-foreground hover:bg-accent',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-control px-4 py-2',
        sm: 'min-h-control px-3 py-2 text-xs',
        icon: 'size-control shrink-0 p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

function Button({ asChild, variant, size, type, ...props }) {
  return renderPrimitive('button', buttonVariants({ variant, size }), {
    'data-slot': 'button',
    type: asChild ? type : type ?? 'button',
    asChild,
    ...props,
  });
}

export { Button };
