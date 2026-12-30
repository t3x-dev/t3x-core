import {
  type DownloadArtifact,
  PortableArtifactSchema,
  type StateExportArtifact,
  StateExportArtifactSchema,
  type StateExportFormat,
} from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

export function supportsExactStateExport(projectId: string, digest: string) {
  return /^sha256:[0-9a-f]{64}$/.test(digest) && Boolean(projectId);
}

export async function fetchStateExport(
  projectId: string,
  digest: string,
  format: StateExportFormat,
  scope: StateExportArtifact['scope'],
  signal?: AbortSignal
) {
  const query = new URLSearchParams({ project_id: projectId, format, scope });
  const response = await fetchWithTimeout(
    `${API_V1}/commits/${encodeURIComponent(digest)}/export?${query}`,
    undefined,
    undefined,
    signal
  );
  const artifact = StateExportArtifactSchema.parse(await handleResponse(response));
  if (artifact.scope !== scope) throw new Error('Export does not match the selected contents');
  return verifyStateExport(artifact, digest, format);
}

/** The version and the schema it was committed under, in one file. */
export async function fetchBundleExport(projectId: string, digest: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ project_id: projectId, format: 'bundle' });
  const response = await fetchWithTimeout(
    `${API_V1}/commits/${encodeURIComponent(digest)}/export?${query}`,
    undefined,
    undefined,
    signal
  );
  const artifact = PortableArtifactSchema.parse(await handleResponse(response));
  return verifyDownloadArtifact(artifact, digest, 'bundle');
}

export async function verifyStateExport(
  artifact: StateExportArtifact,
  digest: string,
  format: StateExportFormat
) {
  await verifyDownloadArtifact(artifact, digest, format);
  return artifact;
}

export async function verifyDownloadArtifact(
  artifact: DownloadArtifact,
  digest: string,
  format: DownloadArtifact['format']
) {
  if (artifact.sourceCommit.digest !== digest || artifact.format !== format) {
    throw new Error('Export does not match the selected revision');
  }
  const bytes = new TextEncoder().encode(artifact.content);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const digestHex = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  if (`sha256:${digestHex}` !== artifact.byteDigest || bytes.byteLength !== artifact.byteLength) {
    throw new Error('Export integrity check failed');
  }
  return artifact;
}

export const downloadStateExport: (
  artifact: Pick<StateExportArtifact, 'content' | 'mimeType' | 'filename'>
) => void = (artifact) => downloadArtifact(artifact);

export function downloadArtifact(
  artifact: Pick<DownloadArtifact, 'content' | 'mimeType' | 'filename'>
) {
  const url = URL.createObjectURL(new Blob([artifact.content], { type: artifact.mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = artifact.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
