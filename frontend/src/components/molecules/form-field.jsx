import { Children, cloneElement, useId } from 'react';
import { Label } from '@/components/ui';
import { renderPrimitive } from '@/lib/render-primitive';

export function FormField({ as = 'div', label, description, error, children, ...props }) {
  const generatedId = useId();
  const control = Children.only(children);
  const id = control.props.id ?? generatedId;
  const describedBy = [
    control.props['aria-describedby'],
    description ? `${id}-description` : null,
    error ? `${id}-error` : null,
  ].filter(Boolean).join(' ') || undefined;

  return renderPrimitive(as, 'flex min-w-0 flex-col gap-field', {
    'data-slot': 'form-field',
    ...props,
    children: (
      <>
        <Label htmlFor={id}>{label}</Label>
        {cloneElement(control, {
          id,
          'aria-describedby': describedBy,
          'aria-invalid': error ? true : control.props['aria-invalid'],
        })}
        {description && <p id={`${id}-description`} className="text-sm text-muted-foreground">{description}</p>}
        {error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}
      </>
    ),
  });
}
