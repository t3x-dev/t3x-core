import type {
  StudioPreview,
  StudioSchemaEditCandidate,
  WorkspaceAuthoringView,
  WorkspaceSchemaDefinitionSnapshot,
} from '@t3x-dev/api-client';
import { canonicalJson, type YValue } from '@t3x-dev/yops';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import type { PublishedSchemaVersionManifest } from '@/types/schemaModules';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { type SchemaDefinition, schemaFieldRows, schemaRecord } from './schemaFieldEditing';
import { bindingFields } from './schemaReading';
import { schemaUsage } from './schemaUsage';

export type SchemaComparisonData = {
  projectId: string;
  workspace?: WorkspaceCandidate;
  authoring?: WorkspaceAuthoringView;
  preview?: StudioPreview;
  expectedCandidate?: Pick<StudioSchemaEditCandidate, 'candidateId' | 'revision'>;
  label?: string;
  pending?: boolean;
  error?: string;
  hasCandidate: boolean;
  candidateNotAdopted?: boolean;
  returnToStudio?: boolean;
};

export type SchemaComparisonMode = 'candidate' | 'releases' | 'impact';
export type ReleaseSelection = { base?: string; target?: string };
export type PublishedDefinition = {
  id: string;
  family: string;
  name: string;
  version: string;
  timestamp?: string;
  definition?: SchemaDefinition;
  hash?: string;
  manifest: PublishedSchemaVersionManifest;
};

export function publishedDefinitions(
  versions: PublishedSchemaVersionManifest[]
): PublishedDefinition[] {
  return versions
    .filter((item) => item.status !== 'draft')
    .map((manifest) => {
      const { canonicalName: name, artifactId, artifactVersionId, version, updatedAt } = manifest;
      const definition = manifest.schema;
      const hash = schemaRecord(manifest.registry).schemaHash;
      return {
        id: artifactVersionId || JSON.stringify([artifactId, name, version, manifest.artifactHash]),
        family: JSON.stringify([artifactId, name]),
        name,
        version,
        timestamp: updatedAt,
        definition:
          definition && typeof definition === 'object' && !Array.isArray(definition)
            ? definition
            : undefined,
        hash: typeof hash === 'string' ? hash : undefined,
        manifest,
      };
    });
}

// The API orders releases newest first. Never substitute another family for a missing endpoint.
export function releasePair(items: PublishedDefinition[], selection: ReleaseSelection) {
  const available = items.filter((item) => item.definition);
  const target = selection.target
    ? available.find((item) => item.id === selection.target)
    : (available.find((item, i) =>
        available.slice(i + 1).some((other) => other.family === item.family)
      ) ?? available[0]);
  const compatible = target
    ? available.filter((item) => item.family === target.family && item.id !== target.id)
    : [];
  const base = selection.base
    ? compatible.find((item) => item.id === selection.base)
    : compatible[0];
  return { base, target, available, compatible };
}

// A saved composition may match a public release byte for byte. That alone
// does not mean this specific version was adopted by the Workspace.
export function workspaceRelease(
  items: PublishedDefinition[],
  data: SchemaComparisonData,
  adopted?: string | null
) {
  const { workspace, projectId, authoring } = data;
  const binding = workspace?.schemaBindings?.[0];
  if (
    !workspace ||
    workspace.projectId !== projectId ||
    !adopted ||
    binding?.mode !== 'pinned' ||
    (binding.schemaHash && binding.schemaHash !== adopted) ||
    (authoring && workspaceVersion(data)?.schemaHash !== adopted)
  )
    return;
  const sources = binding.studioSources;
  if (sources && sources.length > 1) return;
  const source = sources?.[0];
  const name = source?.canonicalName || binding.canonicalName || binding.schemaName;
  if (source && (source.projectId !== projectId || source.version !== binding.version)) return;
  const matches = items.filter(
    (item) =>
      item.name === name &&
      item.version === binding.version &&
      (!source?.artifactVersionId || item.id === source.artifactVersionId) &&
      (!item.hash || item.hash === adopted)
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function compareCandidate(data: SchemaComparisonData, fallback?: SchemaDefinition) {
  const { preview, workspace, authoring, expectedCandidate } = data;
  if (data.error) return { issue: data.error };
  if (data.pending) return { pending: true };
  if (!workspace) return { issue: 'Open Schema from a Workspace to compare its draft.' };
  if (!data.hasCandidate)
    return { issue: 'No candidate to compare. Changes appear here after you edit the definition.' };
  if (!preview?.workspace)
    return { issue: 'The candidate preview is unavailable. Reopen it in Studio.' };
  const revision = workspace.revision;
  const current = authoring?.currentSchema;
  if (
    workspace.projectId !== data.projectId ||
    revision === undefined ||
    preview.workspace.id !== workspace.id ||
    preview.workspace.revision !== revision ||
    (authoring &&
      (authoring.workspaceRevision !== revision ||
        authoring.basis.refName !== workspace.targetBranch)) ||
    preview.freshness?.workspaceRevision !== revision ||
    preview.freshness?.schemaHash !== preview.schemaHash
  )
    return { issue: 'The Workspace or its definition changed. Refresh this preview.' };
  if (
    expectedCandidate &&
    (expectedCandidate.candidateId !== preview.freshness.candidateId ||
      expectedCandidate.revision !== preview.freshness.candidateRevision)
  )
    return { issue: 'This preview is for a different candidate. Refresh before comparing.' };
  const binding = workspace.schemaBindings?.[0];
  const beforeHash = current?.schemaHash ?? binding?.schemaHash;
  if (
    current?.status === 'unknown' ||
    (binding?.schemaHash && current && binding.schemaHash !== current.schemaHash) ||
    (preview.workspace.binding?.schemaHash && preview.workspace.binding.schemaHash !== beforeHash)
  )
    return { issue: 'The exact Workspace definition could not be verified.' };
  const unbound = current
    ? current.status === 'unbound'
    : !binding && preview.workspace.binding === null;
  const before = unbound
    ? {}
    : current
      ? current.definition
      : (preview.workspace.boundSchema ?? fallback);
  if (!preview.report.valid)
    return {
      issue:
        preview.report.issues?.[0]?.message || 'Resolve the candidate checks before comparing.',
    };
  return {
    before,
    beforeHash,
    unbound,
    after: preview.schema,
    afterHash: preview.schemaHash,
    impact: preview.impact,
    revision,
  };
}

export function workspaceVersion(
  data: SchemaComparisonData
): WorkspaceSchemaDefinitionSnapshot | undefined {
  const { workspace, authoring } = data;
  return workspace &&
    authoring?.basis?.refName === workspace.targetBranch &&
    authoring?.workspaceRevision === workspace.revision
    ? authoring?.currentSchema
    : undefined;
}

// Use the whole current draft, never an older selected action. Stop at a
// declared field so an object-valued slot contributes one stored value.
function storedFields(
  fields: ReturnType<typeof bindingFields>,
  binding: WorkspaceSchemaDefinitionSnapshot,
  current: unknown
) {
  const semantic = authoringSemanticContent(current);
  if (semantic) return schemaUsage(fields, semantic);
  if (!current || typeof current !== 'object' || Array.isArray(current)) return;
  const root = binding.bindings[0]?.rootKey;
  const document = schemaRecord(current);
  const locations = new Map<string, { path: string }[]>();
  if (!Object.keys(document).length) return locations;
  if (typeof root !== 'string' || !root || !Object.hasOwn(document, root)) return;
  function visit(path: string, value: unknown) {
    const row = fields.resolve(path);
    if (row?.kind === 'slot') {
      const group = locations.get(row.path) ?? [];
      group.push({ path });
      locations.set(row.path, group);
      return;
    }
    if (path !== root && !row) return;
    for (const [key, child] of Object.entries(schemaRecord(value))) {
      if (key && !key.includes('/')) visit(path + '/' + key, child);
    }
  }
  visit(root, document[root]);
  return locations;
}

// Existing uses are independent of the server's assessment of missing or invalid values.
export function changedFieldUses(data: SchemaComparisonData) {
  const binding = workspaceVersion(data);
  if (!data.preview || binding?.status !== 'bound' || !binding.definition) return;
  const before = bindingFields(binding);
  const after = bindingFields({ ...binding, definition: data.preview.schema });
  const values = new Map<string, { definition: string; path: string }>();
  for (const [fields, other] of [
    [before, after],
    [after, before],
  ]) {
    const usage = storedFields(fields, binding, data.authoring?.current);
    if (!usage) return;
    const compared = new Map(other.rows.map((row) => [row.path, row]));
    for (const row of fields.rows) {
      if (row.kind !== 'slot') continue;
      const next = compared.get(row.path);
      if (
        next &&
        next.required === row.required &&
        canonicalJson(next.definition as YValue) === canonicalJson(row.definition as YValue)
      )
        continue;
      for (const use of usage.get(row.path) ?? [])
        values.set(use.path, { definition: row.semanticPath, path: use.path });
    }
  }
  return [...values.values()];
}

/** Human-readable field changes for exact server contract paths only.
 * Property names containing dots cannot be unambiguously matched to that format. */
export function describeDefinitionChanges(
  before?: SchemaDefinition | null,
  after?: SchemaDefinition | null
) {
  const descriptions = new Map<string, string[]>();
  if (!before || !after) return descriptions;
  const prior = new Map(schemaFieldRows(before).map((row) => [row.path, row]));
  for (const row of schemaFieldRows(after)) {
    if (row.location.some((key) => key.includes('.'))) continue;
    const previous = prior.get(row.path);
    const add = (path: string, text: string) => {
      const messages = descriptions.get(path) ?? [];
      messages.push(text);
      descriptions.set(path, messages);
    };
    if (row.required !== Boolean(previous?.required)) {
      const path =
        row.kind === 'slot'
          ? row.owner.join('.') + '.requiredSlots'
          : row.location.join('.') + '.required';
      add(path, row.semanticPath + (row.required ? ' is now required.' : ' is now optional.'));
    }
    const from = previous?.definition.type;
    const to = row.definition.type;
    if (typeof from === 'string' && typeof to === 'string' && from !== to) {
      add(row.location.join('.') + '.type', row.semanticPath + ' · ' + from + ' → ' + to);
    }
  }
  return descriptions;
}
