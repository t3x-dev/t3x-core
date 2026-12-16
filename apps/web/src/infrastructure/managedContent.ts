import { ContentSnapshotReceiptSchema, ManagedContentPageSchema } from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

function managedPath(namespaceId: string) {
  return `${API_V1}/namespaces/${encodeURIComponent(namespaceId)}/content-snapshots`;
}

export async function fetchManagedContent(
  namespaceId: string,
  cursor: string | null,
  signal: AbortSignal
) {
  const params = new URLSearchParams({ limit: '24' });
  if (cursor) params.set('cursor', cursor);
  const response = await fetchWithTimeout(
    `${managedPath(namespaceId)}?${params}`,
    { cache: 'no-store' },
    undefined,
    signal
  );
  return ManagedContentPageSchema.parse(await handleResponse(response));
}

export async function withdrawManagedContent(namespaceId: string, snapshotId: string) {
  const response = await fetchWithTimeout(
    `${managedPath(namespaceId)}/${encodeURIComponent(snapshotId)}/withdraw`,
    { method: 'POST' }
  );
  const receipt = ContentSnapshotReceiptSchema.parse(await handleResponse(response));
  if (receipt.snapshotId !== snapshotId || receipt.status !== 'withdrawn') {
    throw new Error('The server did not confirm withdrawal of this snapshot.');
  }
  return receipt;
}

export async function updateManagedContentMetadata(
  namespaceId: string,
  snapshotId: string,
  input: { title: string; summary: string; tags: string[] }
) {
  const response = await fetchWithTimeout(
    `${managedPath(namespaceId)}/${encodeURIComponent(snapshotId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
  const receipt = ContentSnapshotReceiptSchema.parse(await handleResponse(response));
  if (receipt.snapshotId !== snapshotId || receipt.status !== 'published')
    throw new Error('The server did not confirm the snapshot metadata update.');
  return receipt;
}
