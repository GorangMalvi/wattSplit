import { Alert, AlertDescription, Button } from '@/components/ui';

export function Feedback({ children, variant = 'destructive', onRetry, onDismiss, ...props }) {
  return (
    <Alert
      variant={variant}
      role={variant === 'success' ? 'status' : 'alert'}
      {...props}
    >
      <AlertDescription>{children}</AlertDescription>
      {(onRetry || onDismiss) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {onRetry && <Button variant="outline" onClick={onRetry}>Retry</Button>}
          {onDismiss && <Button variant="ghost" onClick={onDismiss}>Dismiss</Button>}
        </div>
      )}
    </Alert>
  );
}
