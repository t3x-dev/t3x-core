import {
  type ContentSnapshotPreviewInput,
  ContentSnapshotPreviewSchema,
  ContentSnapshotReceiptSchema,
  PublicContentPageSchema,
  PublicContentSnapshotSchema,
} from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';
import { readGuestExplore } from './explore';

async function submitSnapshot(
  projectId: string,
  input: ContentSnapshotPreviewInput,
  previewDigest?: string
) {
  const url = `${API_V1}/projects/${encodeURIComponent(projectId)}/content-snapshots`;
  const response = await fetchWithTimeout(previewDigest ? url : `${url}/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(previewDigest ? { ...input, previewDigest } : input),
  });
  return handleResponse(response);
}

export async function previewContent(projectId: string, input: ContentSnapshotPreviewInput) {
  return ContentSnapshotPreviewSchema.parse(await submitSnapshot(projectId, input));
}

export async function publishContent(
  projectId: string,
  input: ContentSnapshotPreviewInput,
  previewDigest: string
) {
  return ContentSnapshotReceiptSchema.parse(await submitSnapshot(projectId, input, previewDigest));
}

export async function fetchContentPage(query: string, signal: AbortSignal) {
  return PublicContentPageSchema.parse(await readGuestExplore(`content?${query}`, signal));
}

export async function fetchContentSnapshot(snapshotId: string, signal: AbortSignal) {
  const result = PublicContentSnapshotSchema.parse(
    await readGuestExplore(`content/${encodeURIComponent(snapshotId)}`, signal)
  );
  if (result.snapshotId !== snapshotId)
    throw new Error('Snapshot identity does not match this link.');
  return result;
}
