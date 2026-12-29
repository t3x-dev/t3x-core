import { workspaceShellLocation } from '@/domain/project/repoPath';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { draftStructureRows } from '@/domain/workspaces/draftStructure';
import { withReturnTo } from '@/utils/navigationReturn';
import { compareCandidate, type SchemaComparisonData, workspaceVersion } from './schemaComparison';
import { schemaLink } from './schemaReading';

// The Shell independently resolves its active branch draft and checks these coordinates
// again. Only link to addresses which identify one visible value in this exact snapshot.
export function schemaImpactLocations(data: SchemaComparisonData, base: string) {
  const version = workspaceVersion(data);
  const { workspace, authoring } = data;
  if (
    !authoring ||
    !workspace ||
    !version?.schemaHash ||
    version.status !== 'bound' ||
    !compareCandidate(data).after ||
    workspace.revision === undefined
  )
    return;
  const root = version.bindings[0]?.rootKey;
  if (typeof root !== 'string' || !root || root.includes('/') || version.bindings.length !== 1)
    return;
  const paths = new Map<string, boolean>();
  for (const row of draftStructureRows(authoring.current)) {
    const path = authoringSemanticPath(row.path) ?? row.path;
    if (path.startsWith(root + '/')) paths.set(path, !paths.has(path));
  }
  const branch = workspace.targetBranch;
  const back = schemaLink(
    base,
    branch,
    new URLSearchParams({
      workspace: workspace.id,
      schemaRevision: String(workspace.revision),
      schemaHash: version.schemaHash,
      schemaTab: 'changes',
      schemaCompare: 'impact',
      ...(data.returnToStudio && data.expectedCandidate ? { schemaBack: 'studio' } : {}),
    })
  );
  return (path: string, kind: 'field' | 'content' | 'missing') => {
    if (!path || path.split('/').some((key) => !key || key === '.' || key === '..')) return;
    const address = kind === 'field' || path.startsWith(root + '/') ? path : root + '/' + path;
    if (paths.get(address) === false) return;
    const containing = !paths.has(address) && kind === 'missing';
    const destination = containing ? address.slice(0, address.lastIndexOf('/')) : address;
    if (!paths.get(destination)) return;
    const href = workspaceShellLocation(
      base,
      branch,
      new URLSearchParams({ tool: 'schema-field', field: destination })
    );
    return { href: withReturnTo(href, back), path: destination, containing };
  };
}
