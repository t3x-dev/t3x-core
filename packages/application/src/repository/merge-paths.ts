import {
  type MergeDecision,
  type MergeResult,
  mergeRelations,
  prepareMerge,
  type SemanticContent,
  type TreeNode,
} from '@t3x-dev/core';

/** Admission rules for new writes. Historical v1 replay keeps its original semantics. */
export class MergePathError extends Error {
  constructor(
    message: string,
    readonly code = 'INVALID_MERGE_PATH',
    /** The section to restore, so a page can show the problem next to it. */
    readonly path?: string
  ) {
    super(message);
  }
}

function addPath(paths: Set<string>, path: string, scope: string) {
  if (paths.has(path)) {
    throw new MergePathError(
      `Duplicate path "${path}" in ${scope}. Keep one node or rename the other before merging.`
    );
  }
  paths.add(path);
}

function addTree(paths: Set<string>, node: TreeNode, parent: string, scope: string) {
  if (!node || typeof node.key !== 'string' || !node.key || node.key.includes('/')) {
    throw new MergePathError(`Invalid node key under "${parent || '/'}" in ${scope}.`);
  }
  const path = parent ? `${parent}/${node.key}` : node.key;
  addPath(paths, path, scope);
  if (node.children !== undefined && !Array.isArray(node.children)) {
    throw new MergePathError(`Invalid children at "${path}" in ${scope}.`);
  }
  for (const child of node.children ?? []) addTree(paths, child, path, scope);
}

export function uniqueMergePaths(content: SemanticContent, scope: string) {
  const paths = new Set<string>();
  for (const node of content.trees) addTree(paths, node, '', scope);
  return paths;
}

export function prepareCheckedMerge(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  projectId?: string
) {
  // prepareMerge indexes by path. Check each input before duplicates can collapse.
  uniqueMergePaths(base, 'merge base');
  const sourcePaths = uniqueMergePaths(source, 'source');
  const targetPaths = uniqueMergePaths(target, 'target');
  const prepared = prepareMerge(base, source, target);

  return {
    prepared,
    validatePaths: (decision?: MergeDecision) =>
      validateMergePaths(prepared, sourcePaths, targetPaths, decision, projectId),
  };
}

export function validateMergePaths(
  prepared: MergeResult,
  sourcePaths: ReadonlySet<string>,
  targetPaths: ReadonlySet<string>,
  decision?: MergeDecision,
  projectId?: string
) {
  const paths = new Set(prepared.autoKept);
  for (const [available, selected] of [
    [prepared.onlyInSource, decision?.keepFromSource],
    [prepared.onlyInTarget, decision?.keepFromTarget],
  ] as const) {
    const keep = new Set(selected ?? available);
    for (const path of available) if (keep.has(path)) addPath(paths, path, 'merge result');
  }

  const pending = new Set<string>();
  for (const { path } of prepared.conflicts) {
    const choices = decision?.conflictResolutions;
    const choice = choices && Object.hasOwn(choices, path) ? choices[path] : undefined;
    if (!choice) {
      // A partially saved review can still restore this parent.
      pending.add(path);
    } else if (choice === 'source' || choice === 'target' || choice === 'both') {
      if (choice !== 'target' && sourcePaths.has(path)) addPath(paths, path, 'merge result');
      if (choice !== 'source' && targetPaths.has(path)) addPath(paths, path, 'merge result');
    } else {
      const split = path.lastIndexOf('/');
      if (choice.edit?.key !== path.slice(split + 1)) {
        throw new MergePathError(`Edited node must match conflict path "${path}".`);
      }
      addTree(paths, choice.edit, split < 0 ? '' : path.slice(0, split), 'merge result');
    }
  }

  // An edit may also replace, or bring back, a section that has no conflict.
  const conflicts = new Set(prepared.conflicts.map((conflict) => conflict.path));
  for (const [path, choice] of Object.entries(decision?.conflictResolutions ?? {}))
    if (!conflicts.has(path) && typeof choice === 'object') paths.add(path);

  // Every selected node is visited, so checking its immediate parent covers the full chain.
  for (const path of paths) {
    const split = path.lastIndexOf('/');
    if (split < 0) continue;
    const parent = path.slice(0, split);
    if (!paths.has(parent) && !pending.has(parent)) {
      throw new MergePathError(
        `Missing parent "${parent}" for "${path}". Restore the parent or remove the child before merging.`,
        undefined,
        parent
      );
    }
  }
  validateLocalRelations(mergeRelations(prepared, decision), paths, projectId, pending);
}

export function validateLocalRelations(
  relations: SemanticContent['relations'],
  paths: ReadonlySet<string>,
  projectId?: string,
  pending?: ReadonlySet<string>
) {
  for (const relation of relations) {
    for (const side of ['from', 'to'] as const) {
      const project = relation[side === 'from' ? 'from_project' : 'to_project'];
      const path = relation[side];
      if (project !== undefined && (typeof project !== 'string' || !project.trim())) {
        throw new MergePathError(
          'Invalid project for relation endpoint "' + path + '".',
          'INVALID_MERGE_RELATION'
        );
      }
      if (project && project !== projectId) continue;
      if (!paths.has(path) && !pending?.has(path)) {
        throw new MergePathError(
          `Missing local ${side === 'from' ? 'source' : 'target'} "${path}" for ${relation.from} → ${relation.to} (${relation.type}). Restore the node or remove the relation before merging.`,
          'INVALID_MERGE_RELATION',
          path
        );
      }
    }
  }
}
