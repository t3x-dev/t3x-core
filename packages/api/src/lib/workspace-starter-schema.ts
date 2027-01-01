import { parseDraftActionLedger } from '@t3x-dev/application';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';

/** General structure for a repository that starts from chat before anyone chooses a Schema. */
export const STARTER_SCHEMA_NAME = 't3x/document';

export const starterYSchema = normalizeYSchemaObject({
  yschema: '0.1',
  name: STARTER_SCHEMA_NAME,
  version: 'v1',
  strict: true,
  nodes: {
    overview: {
      description: 'What this document is about.',
      slots: {
        title: { type: 'string', description: 'Document title' },
        summary: { type: 'string', description: 'Short summary' },
      },
    },
    sections: {
      description: 'Topics, notes, decisions or any other written content.',
      repeated: true,
      requiredSlots: ['title'],
      slots: {
        title: { type: 'string', description: 'Section title' },
        body: { type: 'string', description: 'Written content' },
        points: { type: 'array', description: 'List of separate points' },
      },
    },
    tasks: {
      description: 'Work to do, one item per task.',
      repeated: true,
      requiredSlots: ['title'],
      slots: {
        title: { type: 'string', description: 'What needs to be done' },
        detail: { type: 'string', description: 'More detail' },
        owner: { type: 'string', description: 'Person responsible, only if stated' },
        due: { type: 'string', description: 'Due date, only if stated' },
        status: { type: 'string', enum: ['todo', 'in_progress', 'done'] },
      },
    },
  },
});

/** General structure for a repository that starts from a person's own files. */
export const FILES_SCHEMA_NAME = 't3x/files';

/** The name the document keeps those files under. It is not one of the person's folders. */
export const FILES_ROOT_KEY = 'files';

/** Accepts every file as it is. Someone can choose a stricter Schema later. */
export const filesYSchema = normalizeYSchemaObject({
  yschema: '0.1',
  name: FILES_SCHEMA_NAME,
  version: 'v1',
  mode: 'free',
  nodes: {},
});

/** A Draft that has never held content, a commit or a Schema. */
function isUntouched(workspace: Record<string, unknown>): boolean {
  const bindings = workspace.schemaBindings;
  const basis = workspace.authoringBasis as { refHead?: unknown } | undefined;
  if (
    (Array.isArray(bindings) && bindings.length > 0) ||
    workspace.schemaEditCandidate ||
    workspace.schemaPending ||
    !workspace.authoringLedger ||
    basis?.refHead !== null
  )
    return false;
  const { base, actions } = parseDraftActionLedger(workspace.authoringLedger);
  return actions.length === 0 && JSON.stringify(base) === '{}';
}

/**
 * Bind the general starter Schema to an untouched Draft.
 * Generation reads through this view; only publishing the generated change stores the binding.
 * Every other Draft is returned as is, so an existing choice is never replaced or guessed.
 */
export function withStarterSchema(workspace: Record<string, unknown>): Record<string, unknown> {
  if (!isUntouched(workspace)) return workspace;
  return {
    ...workspace,
    schemaBindings: [
      { canonicalName: STARTER_SCHEMA_NAME, version: starterYSchema.version, mode: 'pinned' },
    ],
  };
}

/** Stands for "no Schema" where a generated change has to name one. It is never bound or listed. */
export const NO_SCHEMA_NAME = 't3x/no-schema';

/** States no rules, so it accepts whatever a repository without a Schema holds. */
export const noYSchema = normalizeYSchemaObject({
  yschema: '0.1',
  name: NO_SCHEMA_NAME,
  version: 'v1',
  mode: 'free',
  nodes: {},
});

/** What a generated change is written against: the Schema, the starter for an empty Draft, or none. */
export function withGenerationSchema(workspace: Record<string, unknown>): Record<string, unknown> {
  const started = withStarterSchema(workspace);
  if (Array.isArray(started.schemaBindings) && started.schemaBindings.length > 0) return started;
  return {
    ...started,
    schemaBindings: [{ canonicalName: NO_SCHEMA_NAME, version: noYSchema.version, mode: 'pinned' }],
  };
}

/** A document that holds nothing but a person's files. */
export function isFilesDocument(document: unknown): boolean {
  if (document === null || typeof document !== 'object' || Array.isArray(document)) return false;
  const [root, ...others] = Object.entries(document);
  if (!root || others.length || root[0] !== FILES_ROOT_KEY) return false;
  return root[1] !== null && typeof root[1] === 'object' && !Array.isArray(root[1]);
}

/** Bind the files Schema when the first change to an untouched Draft adds only files. */
export function withFilesSchema(
  workspace: Record<string, unknown>,
  document: unknown
): Record<string, unknown> {
  if (!isFilesDocument(document) || !isUntouched(workspace)) return workspace;
  return {
    ...workspace,
    schemaBindings: [
      { canonicalName: FILES_SCHEMA_NAME, version: filesYSchema.version, mode: 'pinned' },
    ],
  };
}
