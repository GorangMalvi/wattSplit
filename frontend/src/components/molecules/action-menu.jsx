import { Button } from '@/components/ui';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useRef } from 'react';

export function ActionMenu({ label, actions, triggerRef, className }) {
  const opensDialog = useRef(false);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button ref={triggerRef} variant="outline" className={cn('whitespace-nowrap', className)}>
          {label}
          <span aria-hidden="true" className="mb-0.5 size-1.5 shrink-0 rotate-45 border-b border-e border-current text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="end"
        className="grid w-52 gap-0.5 p-1"
        onCloseAutoFocus={(event) => {
          if (opensDialog.current) event.preventDefault();
          opensDialog.current = false;
        }}
      >
        {actions.map((action) => (
          <PopoverClose key={action.label} asChild>
            <Button
              variant="ghost"
              disabled={action.disabled}
              className={cn(
                'justify-start text-start',
                action.destructive && 'text-destructive hover:bg-destructive/10'
              )}
              onClick={() => {
                opensDialog.current = Boolean(action.opensDialog);
                action.onSelect();
              }}
            >
              {action.label}
            </Button>
          </PopoverClose>
        ))}
      </PopoverContent>
    </Popover>
  );
}
