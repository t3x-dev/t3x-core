type Hashed = { schemaHash?: string | null };

function schemaHashes(workspace: Record<string, unknown>) {
  const edit = workspace.schemaEditCandidate as
    | { authoringDraft?: { resultSchemaHash?: string } }
    | undefined;
  const base = workspace.workspaceSchemaBase as { snapshot?: Hashed } | undefined;
  return {
    edited: edit?.authoringDraft?.resultSchemaHash,
    used: (workspace.schemaBindings as Hashed[] | undefined)?.[0]?.schemaHash,
    committed: base?.snapshot?.schemaHash,
  };
}

/** A saved Schema edit still waits until the Workspace uses its result and a Commit holds it. */
export function hasWaitingSchemaEdit(workspace: Record<string, unknown>) {
  if (!workspace.schemaEditCandidate) return false;
  const { edited, used, committed } = schemaHashes(workspace);
  return !edited || edited !== used || used !== committed;
}

/**
 * The Workspace when it moves to another Schema. An edit that it already used is finished. If it
 * stayed, it would come back as a waiting change that undoes the newer Schema.
 */
export function withoutFinishedSchemaEdit(workspace: Record<string, unknown>, nextHash: unknown) {
  const { edited, used } = schemaHashes(workspace);
  if (!edited || edited !== used || nextHash === used) return workspace;
  const { schemaEditCandidate: _finished, ...rest } = workspace;
  return rest;
}
