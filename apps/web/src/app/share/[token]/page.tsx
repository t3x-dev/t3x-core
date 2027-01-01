'use client';

/**
 * Share Page — Read-only viewer for shared entities.
 *
 * Resolves a share token and displays the shared version
 * in a minimal read-only layout without the App Shell (no sidebar).
 */

import { AlertCircle, Loader2 } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatUserFacingError } from '@/domain/format/errors';
import { framedPage, PAGE_SANDBOX } from '@/domain/project/framedPage';
import * as api from '@/infrastructure';

export default function SharePage() {
  const params = useParams();
  const token = params.token as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState<api.ShareResolveResult | null>(null);

  useEffect(() => {
    if (!token) return;

    api
      .resolveShareLink(token)
      .then((result) => {
        setShared(result);
        setLoading(false);
      })
      .catch((err) => {
        setError(formatUserFacingError(err, 'Share link not found or expired.'));
        setLoading(false);
      });
  }, [token]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--surface-app)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--text-tertiary)]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--surface-app)]">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Link Not Found</h1>
          <p className="text-[var(--text-secondary)] max-w-md">{error}</p>
          <Button variant="outline" onClick={() => (window.location.href = '/')}>
            Go to T3X
          </Button>
        </div>
      </div>
    );
  }

  const entityType = shared?.token_info.entity_type;
  if (entityType === 'commit' && shared?.page) {
    return <SharedVersionPage page={shared.page} />;
  }

  // Fallback for unsupported entity types
  return (
    <div className="flex h-screen items-center justify-center bg-[var(--surface-app)]">
      <p className="text-[var(--text-secondary)]">Unsupported entity type: {entityType}</p>
    </div>
  );
}

/** The page a person shared. The sandbox keeps it away from this site's session. */
function SharedVersionPage({ page }: { page: string }) {
  return (
    <main className="flex h-dvh flex-col bg-[var(--surface-card)]">
      <iframe
        sandbox={PAGE_SANDBOX}
        srcDoc={framedPage(page)}
        title="Shared page"
        className="min-h-0 w-full flex-1"
      />
      <footer className="border-t border-[var(--stroke-divider)] px-4 py-2 text-center text-xs text-[var(--text-secondary)]">
        Shared with{' '}
        <a href="/" className="font-medium text-[var(--text-primary)] hover:underline">
          T3X
        </a>
      </footer>
    </main>
  );
}
