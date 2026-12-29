import Link from 'next/link';
import { Button } from '@/components/ui/button';

/** The same words for a private project and for one that does not exist. */
export function RepositoryUnavailable({ guest = false }: { guest?: boolean }) {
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
