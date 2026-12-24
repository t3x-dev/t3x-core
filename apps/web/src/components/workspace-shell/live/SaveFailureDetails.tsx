import type { T3xApiError } from '@t3x-dev/api-client';
import { JsonBlock } from '@/components/shared/JsonView';

export function SaveFailureDetails({ error }: { error?: T3xApiError }) {
  if (!error) return null;
  return (
    <details>
      <summary>Error details</summary>
      <code>{error.code}</code>
      {error.requestId && (
        <p>
          Request · <code>{error.requestId}</code>
        </p>
      )}
      {error.details && (
        <JsonBlock className="whitespace-pre-wrap break-words" value={error.details} />
      )}
    </details>
  );
}
