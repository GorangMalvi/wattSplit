import { renderPrimitive } from '@/lib/render-primitive';

export function TableContainer(props) {
  return renderPrimitive(
    'div',
    'relative w-full overflow-x-auto rounded-lg border border-border',
    { 'data-slot': 'table-container', ...props }
  );
}

export function Table(props) {
  return renderPrimitive('table', 'w-full caption-bottom text-sm', { 'data-slot': 'table', ...props });
}

export function TableHeader(props) {
  return renderPrimitive('thead', 'bg-muted [&_tr]:border-b', { 'data-slot': 'table-header', ...props });
}

export function TableBody(props) {
  return renderPrimitive('tbody', '[&_tr:last-child]:border-0', { 'data-slot': 'table-body', ...props });
}

export function TableFooter(props) {
  return renderPrimitive(
    'tfoot',
    'border-t border-border bg-muted/50 font-medium',
    { 'data-slot': 'table-footer', ...props }
  );
}

export function TableRow(props) {
  return renderPrimitive(
    'tr',
    'border-b border-border transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted',
    { 'data-slot': 'table-row', ...props }
  );
}

export function TableHead({ scope = 'col', ...props }) {
  return renderPrimitive(
    'th',
    'h-10 whitespace-nowrap px-3 text-left align-middle font-semibold text-muted-foreground sm:px-4',
    { 'data-slot': 'table-head', scope, ...props }
  );
}

export function TableCell(props) {
  return renderPrimitive('td', 'px-3 py-3 align-middle sm:px-4', { 'data-slot': 'table-cell', ...props });
}

export function TableLabel({ children, ...props }) {
  return renderPrimitive('span', 'block w-max max-w-[calc(var(--width-table-key)-2rem)] truncate', {
    title: children,
    ...props,
    children,
  });
}
