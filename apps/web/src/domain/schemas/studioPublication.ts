import type { StudioPreview } from '@t3x-dev/api-client';

export function studioPublicationBlocker(
  preview: StudioPreview | undefined,
  candidateIds: readonly string[]
): string | undefined {
  if (
    !preview?.workspace ||
    !preview.freshness?.candidateId ||
    !preview.freshness.candidateRevision
  )
    return 'Save the schema before publishing.';
  if (!candidateIds.length) return 'Combine a module before publishing.';
  if (!preview.adoption.allowed)
    return preview.adoption.reason ?? 'The selected sources cannot be published.';
  if (!preview.report.valid || !preview.impact?.canPublish)
    return 'Fix the checks before publishing.';
}
