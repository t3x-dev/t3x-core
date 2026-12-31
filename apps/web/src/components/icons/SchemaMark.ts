import { createLucideIcon } from 'lucide-react';

/** A fence with one block inside: the rules around a value. It draws like every other icon. */
export const SchemaMark = createLucideIcon('SchemaMark', [
  ['path', { d: 'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5', strokeLinecap: 'square', key: 'fence' }],
  ['path', { d: 'M9 9h6v6H9z', fill: 'currentColor', strokeWidth: '1', key: 'block' }],
]);
