'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useDocumentTitle } from '@/hooks/shared/useDocumentTitle';

/** The same words for a private project and for one that does not exist. */
export function RepositoryUnavailable({ guest = false }: { guest?: boolean }) {
  useDocumentTitle('Repository unavailable · T3X');
  return (
    <div className="flex flex-col items-center gap-4 p-8 text-center">
      <h1 className="font-medium">Repository unavailable</h1>
      <p className="text-sm text-muted-foreground">
        This repository may have moved, or you may not have access.
      </p>
      <Button asChild variant="outline">
        {guest ? (
          <Link href="/explore">Back to Discover</Link>
        ) : (
          <Link href="/repositories">Back to repositories</Link>
        )}
      </Button>
    </div>
  );
}
