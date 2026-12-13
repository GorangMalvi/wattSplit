import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { renderPrimitive } from '@/lib/render-primitive';
import { cn } from '@/lib/utils';
import { Button } from './button';

const AlertDialog = AlertDialogPrimitive.Root;

function AlertDialogContent({ className, ...props }) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay data-slot="overlay" className="fixed inset-0 z-50 bg-foreground/60" />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(
          'fixed left-1/2 top-1/2 z-50 grid max-h-[90vh] w-[calc(100%_-_2rem)] max-w-lg '
          + '-translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border border-border bg-card p-5 shadow-lg sm:p-6',
          className
        )}
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogTitle({ className, ...props }) {
  return <AlertDialogPrimitive.Title className={cn('text-lg font-semibold', className)} {...props} />;
}

function AlertDialogDescription({ className, ...props }) {
  return <AlertDialogPrimitive.Description className={cn('text-sm leading-relaxed text-muted-foreground', className)} {...props} />;
}

function AlertDialogFooter(props) {
  return renderPrimitive('div', 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', {
    'data-slot': 'alert-dialog-footer',
    ...props,
  });
}

function AlertDialogCancel(props) {
  return (
    <AlertDialogPrimitive.Cancel asChild>
      <Button variant="outline" {...props} />
    </AlertDialogPrimitive.Cancel>
  );
}

export { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel };
