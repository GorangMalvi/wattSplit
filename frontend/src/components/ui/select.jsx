import * as SelectPrimitive from '@radix-ui/react-select';
import { cn } from '@/lib/utils';
import { controlFocus, controlSurface } from './control-styles';

export function Select({ value, options, onValueChange, name, required, disabled, placeholder = 'Select', className, ...props }) {
  return (
    <SelectPrimitive.Root
      value={String(value ?? '')}
      onValueChange={onValueChange}
      name={name}
      required={required}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        className={cn(controlSurface, controlFocus, 'flex items-center justify-between gap-3 text-start hover:bg-muted', className)}
        {...props}
      >
        <span className="min-w-0 flex-1 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
          <span className="mb-0.5 size-1.5 rotate-45 border-b border-e border-current" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          data-slot="select-content"
          position="popper"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[60] min-w-[var(--radix-select-trigger-width)] max-w-[var(--radix-select-content-available-width)] rounded-lg border border-border bg-card shadow-lg"
        >
          <SelectPrimitive.Viewport className="max-h-[min(18rem,var(--radix-select-content-available-height))] p-1">
            {options.map(({ value: optionValue, label }) => (
              <SelectPrimitive.Item
                key={optionValue}
                value={String(optionValue)}
                className="relative flex min-h-control cursor-default select-none items-center rounded-md py-1.5 pe-8 ps-3 text-sm outline-none data-[highlighted]:bg-muted data-[state=checked]:font-semibold"
              >
                <span className="min-w-0 truncate"><SelectPrimitive.ItemText>{label}</SelectPrimitive.ItemText></span>
                <SelectPrimitive.ItemIndicator className="absolute end-3 flex size-4 items-center justify-center text-primary">
                  <span className="h-2.5 w-1.5 rotate-45 border-b-2 border-e-2 border-current" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
