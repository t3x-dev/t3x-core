/**
 * API connection status indicator
 */

import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatUserFacingError, isServerFault } from '@/domain/format/errors';
import { cn } from '@/utils/cn';

/** Why a read failed. A fault inside T3X has no cause worth reading, so it says what matters. */
export function readFailure(error: unknown): string {
  return isServerFault(error)
    ? 'Your work is safe.'
    : formatUserFacingError(error, 'Your work is safe.');
}

export function LoadingSpinner({
  message = 'Loading...',
  className,
}: {
  message?: string;
  className?: string;
}) {
  return (
    <div
      className={cn('flex items-center justify-center gap-3 p-8 text-muted-foreground', className)}
    >
      <Loader2 className="h-5 w-5 animate-spin" />
      <span className="text-sm">{message}</span>
    </div>
  );
}

/** A page that could not be read. Nothing was being saved, so the reader's work is safe. */
export function ErrorMessage({
  error,
  onRetry,
  what = 'This page',
}: {
  error: Error;
  onRetry?: () => void;
  /** What did not load, as the reader calls it: "Reviews", "This version". */
  what?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-4 p-8 text-center">
      <AlertCircle className="h-8 w-8 text-destructive" />
      <div className="space-y-1">
        <p className="font-medium text-foreground">{what} did not load</p>
        <p className="text-sm text-muted-foreground">{readFailure(error)}</p>
      </div>
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
