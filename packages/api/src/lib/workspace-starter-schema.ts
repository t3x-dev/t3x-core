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

/**
 * Bind the general starter Schema to a Draft that has never held content, a commit or a Schema.
 * Generation reads through this view; only publishing the generated change stores the binding.
 * Every other Draft is returned as is, so an existing choice is never replaced or guessed.
 */
export function withStarterSchema(workspace: Record<string, unknown>): Record<string, unknown> {
  const bindings = workspace.schemaBindings;
  const basis = workspace.authoringBasis as { refHead?: unknown } | undefined;
  if (
    (Array.isArray(bindings) && bindings.length > 0) ||
    workspace.schemaEditCandidate ||
    workspace.schemaPending ||
    !workspace.authoringLedger ||
    basis?.refHead !== null
  )
    return workspace;
  const { base, actions } = parseDraftActionLedger(workspace.authoringLedger);
  if (actions.length || JSON.stringify(base) !== '{}') return workspace;
  return {
    ...workspace,
    schemaBindings: [
      { canonicalName: STARTER_SCHEMA_NAME, version: starterYSchema.version, mode: 'pinned' },
    ],
  };
}
