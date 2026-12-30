import { z } from '@hono/zod-openapi';

const JsonObject = z.record(z.string(), z.unknown());

/** Fields the server writes. A client may send them back, and the save ignores or checks them. */
const SERVER_FIELDS = [
  'assistantSchemaSettings',
  'authoringBasis',
  'authoringDeletionAuthorizations',
  'authoringHistory',
  'authoringLedger',
  'authoringReconciliations',
  'backendCandidateId',
  'commitOverride',
  'fieldOrder',
  'hasAuthoring',
  'lastCommitHash',
  'revision',
  'schemaActivity',
  'schemaEditCandidate',
  'schemaPending',
  'schemaPreparations',
  'workspaceSchemaBase',
] as const;

/** What a person or an app may save on a workspace. Every field is optional on a later save. */
export const WorkspaceInputSchema = z
  .object({
    id: z.string(),
    projectId: z.string(),
    title: z.string(),
    summary: z.string(),
    // The save corrects a status that does not fit, see resolveReviewSaveStatus.
    status: z.string(),
    updatedAt: z.string(),
    baseCommitHash: z.string().nullable(),
    targetBranch: z.string(),
    sourceBundle: z.array(JsonObject),
    schemaBindings: z.array(JsonObject),
    schemaComposition: JsonObject.nullable(),
    schemaCandidate: JsonObject,
    schemaReview: JsonObject,
    yopsDraft: z.object({ operations: z.array(JsonObject).optional() }).catchall(z.unknown()),
    outputTargets: z.array(JsonObject),
    sourceArtifact: JsonObject.nullable(),
    extractionProposal: JsonObject.nullable(),
    // The ESPHome check reads this on a workspace without authoring.
    device: JsonObject,
  })
  .partial()
  .catchall(z.unknown());

const KNOWN = new Set<string>([...Object.keys(WorkspaceInputSchema.shape), ...SERVER_FIELDS]);

/** Names T3X does not know. A name that is already saved stays allowed, so older drafts keep working. */
export function unknownWorkspaceFields(
  workspace: Record<string, unknown>,
  stored: Record<string, unknown>
): string[] {
  return Object.keys(workspace).filter((name) => !KNOWN.has(name) && !Object.hasOwn(stored, name));
}
