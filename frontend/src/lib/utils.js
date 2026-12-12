import { clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const mergeClasses = extendTailwindMerge({
  extend: {
    theme: { spacing: ['card', 'control', 'field', 'section'] },
    classGroups: {
      'min-h': [{ 'min-h': ['control'] }],
      'max-w': [{ 'max-w': ['app'] }],
    },
  },
});

export function cn(...inputs) {
  return mergeClasses(clsx(inputs));
}
