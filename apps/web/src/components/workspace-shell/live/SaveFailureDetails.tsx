import type { T3xApiError } from '@t3x-dev/api-client';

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
        <pre className="whitespace-pre-wrap break-words">
          {JSON.stringify(error.details, null, 2)}
        </pre>
      )}
    </details>
  );
}
