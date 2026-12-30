import { DEMO_WORKSPACE_FIXTURE } from '@t3x-dev/core';
import type { Project } from '@/types/api';

export function isDemoWorkspaceProject(project: Project): boolean {
  const metadata = project.metadata ?? {};
  return (
    metadata.demo_fixture_id === DEMO_WORKSPACE_FIXTURE.id ||
    (metadata.is_demo === true && project.name === DEMO_WORKSPACE_FIXTURE.project.name)
  );
}
