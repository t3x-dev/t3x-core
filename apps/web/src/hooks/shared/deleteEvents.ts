'use client';

export const PROJECT_DELETED_EVENT = 't3x:project-deleted';
export const PROJECT_RESTORED_EVENT = 't3x:project-restored';

export interface ProjectDeletedDetail {
  projectId: string;
}

export function dispatchProjectDeleted(detail: ProjectDeletedDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ProjectDeletedDetail>(PROJECT_DELETED_EVENT, { detail }));
}

export function dispatchProjectRestored(detail: ProjectDeletedDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ProjectDeletedDetail>(PROJECT_RESTORED_EVENT, { detail }));
}
