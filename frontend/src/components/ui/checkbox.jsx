import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { cn } from '@/lib/utils';
import { controlFocus } from './control-styles';

export function Checkbox({ className, ...props }) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        'group inline-flex size-control items-center justify-center rounded-md align-middle hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:opacity-60',
        controlFocus,
        className
      )}
      {...props}
    >
      <span className="flex size-5 items-center justify-center rounded border border-input bg-card transition-colors group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary">
        <CheckboxPrimitive.Indicator className="-mt-0.5 h-2.5 w-1.5 rotate-45 border-b-2 border-e-2 border-primary-foreground" />
      </span>
    </CheckboxPrimitive.Root>
  );
}
