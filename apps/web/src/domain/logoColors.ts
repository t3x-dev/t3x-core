import type { RepositoryIconSelection } from '@t3x-dev/api-client';

/** The ground, the shape on it, and its one lit part. The same in the light and dark theme. */
export const LOGO_COLORS: Record<
  RepositoryIconSelection['color'],
  { name: string; ground: string; shape: string; lit: string }
> = {
  slate: { name: 'Graphite', ground: '#17191c', shape: '#fff', lit: '#f5b83d' },
  stone: { name: 'Stone', ground: '#e3e6ea', shape: '#17191c', lit: '#d97706' },
  sky: { name: 'Blue', ground: '#1f4e8c', shape: '#fff', lit: '#8fd0ff' },
  teal: { name: 'Teal', ground: '#0f5f5c', shape: '#fff', lit: '#8be8d2' },
  violet: { name: 'Plum', ground: '#5a2d66', shape: '#fff', lit: '#f0a8d8' },
  rose: { name: 'Clay', ground: '#a3452c', shape: '#fff', lit: '#ffd29b' },
  amber: { name: 'Amber', ground: '#8a5a0a', shape: '#fff', lit: '#ffd584' },
};
