import { branchWorkspaceId } from '@/domain/workspaces/navigation';
import type { Material } from '@/types/api';
import type { WorkspaceCandidate } from '@/types/workspaces';

export function getProjectWorkspaceStarterCandidate(
  projectId: string,
  materials: Material[] = [],
  targetBranch = 'main',
  baseCommitHash: string | null = null,
  ownerId?: string | null
): WorkspaceCandidate {
  const normalizedBranch = targetBranch.trim() || 'main';
  const workspaceId = branchWorkspaceId(normalizedBranch, ownerId);

  return {
    id: workspaceId,
    projectId,
    title: normalizedBranch === 'main' ? 'Main workspace' : `${normalizedBranch} workspace`,
    summary: 'Collect source evidence and build the next structured state commit.',
    status: 'draft',
    updatedAt: new Date().toISOString(),
    baseCommitHash,
    targetBranch: normalizedBranch,
    sourceBundle: materials.map(materialToSourceBundleItem),
    schemaBindings: [],
    schemaCandidate: {
      summary: 'Add source evidence, then generate a candidate proposal.',
      fields: [],
    },
    schemaReview: {
      verdict: 'needs_review',
      summary: 'This workspace needs source-backed candidate extraction.',
      gaps: ['Generate a candidate proposal from source evidence.'],
    },
    yopsDraft: {
      id: `draft:${workspaceId}`,
      operations: [],
    },
    outputTargets: [],
  };
}

export function repairLeakedWorkspacePreviewCandidate(
  candidate: WorkspaceCandidate,
  starter: WorkspaceCandidate
): WorkspaceCandidate {
  if (!isLeakedWorkspacePreviewCandidate(candidate)) return candidate;

  return {
    ...starter,
    id: candidate.id,
    ...(candidate.revision === undefined ? {} : { revision: candidate.revision }),
    sourceBundle: candidate.sourceBundle,
    updatedAt: candidate.updatedAt,
  };
}

function isLeakedWorkspacePreviewCandidate(candidate: WorkspaceCandidate): boolean {
  return (
    candidate.projectId !== 'preview_project' &&
    candidate.id === 'workspace_prd_handoff' &&
    candidate.title === 'PRD audience handoff' &&
    candidate.targetBranch === 'feature/prd-audience' &&
    candidate.baseCommitHash === 'sha256:base-prd' &&
    candidate.yopsDraft.id === 'draft_prd_handoff' &&
    candidate.yopsDraft.proposalMode === 'fixture' &&
    !candidate.lastCommitHash
  );
}

export function materialToSourceBundleItem(material: Material) {
  return {
    id: materialSourceId(material.id),
    type: materialSourceBundleType(material),
    title: material.title,
    description: material.content_excerpt,
    materialId: material.id,
    contentHash: material.content_hash,
    tokenEstimate: material.token_estimate,
    fileName: material.filename ?? undefined,
    ...(isYamlMaterial(material)
      ? { format: 'yaml' as const }
      : isTextMaterial(material)
        ? { format: 'text' as const }
        : {}),
    previewText: material.content_excerpt,
  };
}

function isYamlMaterial(material: Material): boolean {
  const mimeType = material.mime_type?.toLowerCase() ?? '';
  const filename = material.filename?.toLowerCase() ?? '';
  return (
    mimeType === 'application/yaml' ||
    mimeType === 'application/x-yaml' ||
    mimeType === 'text/yaml' ||
    filename.endsWith('.yaml') ||
    filename.endsWith('.yml')
  );
}

export function materialSourceId(materialId: string): string {
  return `material:${materialId}`;
}

function materialSourceBundleType(material: Material) {
  if (isTextMaterial(material)) return 'text' as const;
  return material.source_type === 'document' ? ('document' as const) : ('import' as const);
}

function isTextMaterial(material: Material): boolean {
  const mimeType = material.mime_type?.toLowerCase() ?? '';
  const filename = material.filename?.toLowerCase() ?? '';
  return mimeType === 'text/plain' || filename.endsWith('.txt');
}
