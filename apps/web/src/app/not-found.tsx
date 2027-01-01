import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Page not found · T3X' };

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="font-medium">This page does not exist</h1>
      <Button asChild variant="outline">
        <Link href="/">Back to T3X</Link>
      </Button>
    </main>
  );
}
