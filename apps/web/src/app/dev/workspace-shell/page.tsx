import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { WorkspacePreview } from './WorkspacePreview';

export const metadata: Metadata = { title: '工作区预览 · T3X' };

export default function WorkspaceShellPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <WorkspacePreview />;
}
