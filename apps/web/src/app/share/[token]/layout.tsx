import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Shared chat · T3X' };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
