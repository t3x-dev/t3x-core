import {
  decideProjectWorkspaceSourceRevert,
  decideProjectWorkspaceSourceTransition,
  decideProjectWorkspaceTransition,
  getLatestWorkspaceTransitionReviewSnapshot,
  getWorkspaceTransitionReviewSnapshot,
  listProjectWorkspaces,
  listWorkspaceTransitionReviewSnapshots,
  reviewProjectWorkspaceSourceRevert,
  reviewProjectWorkspaceSourceTransition,
  reviewProjectWorkspaceTransition,
  saveProjectWorkspace,
  type WorkspaceSaveResponse,
  type WorkspaceSourceChange,
  type WorkspaceSourceTransitionDecisionResponse,
  type WorkspaceSourceTransitionPrecondition,
  type WorkspaceSourceTransitionReviewResponse,
  type WorkspaceTransitionContent,
  type WorkspaceTransitionDecisionResponse,
  type WorkspaceTransitionOutcome,
  type WorkspaceTransitionPrecondition,
  type WorkspaceTransitionReviewResponse,
  type WorkspaceTransitionReviewSnapshotResponse,
} from '@/infrastructure/workspaces';
import type { WorkspaceCandidate, WorkspaceSourceArtifact } from '@/types/workspaces';

export function fetchProjectWorkspaces(
  projectId: string,
  branch?: string,
  signal?: AbortSignal
): Promise<WorkspaceCandidate[]> {
  return listProjectWorkspaces(projectId, branch, signal);
}

export function saveWorkspaceDraft(
  projectId: string,
  workspaceId: string,
  workspace: WorkspaceCandidate
): Promise<WorkspaceSaveResponse> {
  return saveProjectWorkspace(projectId, workspaceId, workspace);
}

export function reviewWorkspaceTransition(
  projectId: string,
  workspaceId: string,
  content: WorkspaceTransitionContent,
  why: string | undefined,
  ifRevision: number
): Promise<WorkspaceTransitionReviewResponse> {
  return reviewProjectWorkspaceTransition(projectId, workspaceId, content, why, ifRevision);
}

export function decideWorkspaceTransition(
  projectId: string,
  workspaceId: string,
  input: {
    transitionId: string;
    content?: WorkspaceTransitionContent;
    why?: string;
    outcome: WorkspaceTransitionOutcome;
    decisionReason?: string;
    precondition: WorkspaceTransitionPrecondition;
  }
): Promise<WorkspaceTransitionDecisionResponse> {
  return decideProjectWorkspaceTransition(projectId, workspaceId, input);
}

export function fetchWorkspaceTransitionReviewSnapshot(
  projectId: string,
  workspaceId: string,
  snapshotId: string,
  signal?: AbortSignal
): Promise<WorkspaceTransitionReviewSnapshotResponse> {
  return getWorkspaceTransitionReviewSnapshot(projectId, workspaceId, snapshotId, signal);
}

export function fetchWorkspaceTransitionReviewSnapshots(projectId: string, workspaceId: string) {
  return listWorkspaceTransitionReviewSnapshots(projectId, workspaceId);
}

export function fetchLatestWorkspaceTransitionReviewSnapshot(
  projectId: string,
  workspaceId: string,
  transitionId?: string
): Promise<WorkspaceTransitionReviewSnapshotResponse> {
  return getLatestWorkspaceTransitionReviewSnapshot(projectId, workspaceId, transitionId);
}

export function reviewWorkspaceSourceTransition(
  projectId: string,
  workspaceId: string,
  input: {
    artifact: WorkspaceSourceArtifact;
    change: WorkspaceSourceChange;
    why?: string;
    ifRevision: number;
  }
): Promise<WorkspaceSourceTransitionReviewResponse> {
  return reviewProjectWorkspaceSourceTransition(projectId, workspaceId, input);
}

export function decideWorkspaceSourceTransition(
  projectId: string,
  workspaceId: string,
  input: {
    transitionId: string;
    artifact: WorkspaceSourceArtifact;
    change: WorkspaceSourceChange;
    why?: string;
    outcome: WorkspaceTransitionOutcome;
    decisionReason?: string;
    precondition: WorkspaceSourceTransitionPrecondition;
  }
): Promise<WorkspaceSourceTransitionDecisionResponse> {
  return decideProjectWorkspaceSourceTransition(projectId, workspaceId, input);
}

export function reviewWorkspaceSourceRevert(
  projectId: string,
  workspaceId: string,
  input: { commitId: string; why?: string; ifRevision: number }
): Promise<WorkspaceSourceTransitionReviewResponse> {
  return reviewProjectWorkspaceSourceRevert(projectId, workspaceId, input);
}

export function decideWorkspaceSourceRevert(
  projectId: string,
  workspaceId: string,
  input: {
    transitionId: string;
    commitId: string;
    why?: string;
    outcome: WorkspaceTransitionOutcome;
    decisionReason?: string;
    precondition: WorkspaceSourceTransitionPrecondition;
  }
): Promise<WorkspaceSourceTransitionDecisionResponse> {
  return decideProjectWorkspaceSourceRevert(projectId, workspaceId, input);
}

export type {
  WorkspaceSourceChange,
  WorkspaceSourceTransitionPrecondition,
  WorkspaceSourceTransitionReviewResponse,
};
