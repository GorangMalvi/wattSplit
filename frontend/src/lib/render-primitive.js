import { Slot } from '@radix-ui/react-slot';
import { Children, cloneElement, createElement } from 'react';
import { cn } from './utils';

export function renderPrimitive(element, baseClasses, { asChild, className, children, ...props }) {
  if (!asChild) {
    return createElement(element, { ...props, className: cn(baseClasses, className) }, children);
  }

  const child = Children.only(children);
  // Merge utility conflicts here. Slot still composes refs, events, and native props.
  const classes = cn(baseClasses, className, child.props.className);
  return createElement(Slot, { ...props, className: classes }, cloneElement(child, { className: undefined }));
}
