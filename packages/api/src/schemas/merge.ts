import { z } from '@hono/zod-openapi';
import { MergeSchemaResolutionSchema } from '@t3x-dev/api-client';
import type { MergeChoice } from '@t3x-dev/core';

const MergeResolutionSchema = z.union([
  z.literal('source'),
  z.literal('target'),
  z.literal('both'),
  // Tree-primary merges edit a TreeNode; keep the transport flexible while
  // core validates the deterministic merge decision.
  z.object({ edit: z.any() }),
]);

/**
 * FrameMergeDecision schema (user decisions for executeFrameMerge)
 */
export const FrameMergeDecisionSchema = z.object({
  schemaResolution: MergeSchemaResolutionSchema.optional(),
  conflictResolutions: z.record(z.string(), MergeResolutionSchema).openapi({
    description: 'How to resolve each conflicted frame (frameId -> resolution)',
  }),
  keepFromSource: z.array(z.string()).openapi({
    description: 'Frame IDs from onlyInSource to keep',
  }),
  keepFromTarget: z.array(z.string()).openapi({
    description: 'Frame IDs from onlyInTarget to keep',
  }),
  keepRelationsFromSource: z.boolean().openapi({
    description: 'Whether to keep source-only relations',
  }),
  keepRelationsFromTarget: z.boolean().openapi({
    description: 'Whether to keep target-only relations',
  }),
});

const MergeChoicesSchema = z
  .record(
    z.string(),
    z.union([
      z.literal('source'),
      z.literal('target'),
      z.object({ value: z.unknown().refine((value) => value !== undefined) }).strict(),
    ]) as z.ZodType<MergeChoice>
  )
  .openapi({
    type: 'object',
    description:
      'One choice per change id from `changes` in the merge review: `source` takes it, `target` leaves it out, and `{ value }` writes your own. A clean change without a choice is taken.',
  });

/** A draft keeps the choices next to the decision that they were written as. */
export const StoredMergeDecisionSchema = FrameMergeDecisionSchema.extend({
  choices: MergeChoicesSchema.optional(),
});

const MergeChoiceRequestSchema = z
  .object({
    choices: MergeChoicesSchema,
    schemaResolution: MergeSchemaResolutionSchema.optional(),
    keepRelationsFromSource: z.boolean().default(true),
    keepRelationsFromTarget: z.boolean().default(true),
  })
  .strict();

/** A request decides per change, or per section. */
export const MergeDecisionRequestSchema = z.union([
  MergeChoiceRequestSchema,
  FrameMergeDecisionSchema.strict(),
]);
export type MergeDecisionRequest = z.infer<typeof MergeDecisionRequestSchema>;

export const MergeChangeSchema = z.object({
  id: z.string().openapi({ description: 'Send this back in `choices`.' }),
  node: z.string(),
  path: z.string().openapi({
    description: 'JSON pointer inside the section. Empty for the whole section.',
  }),
  kind: z.enum(['added', 'removed', 'updated', 'reordered']),
  from: z.enum(['source', 'target', 'both']),
  conflict: z.boolean().openapi({ description: 'True when a choice is required.' }),
  reason: z.enum(['changed', 'removed', 'added', 'order', 'unnamed']).optional().openapi({
    description:
      'Why a conflict needs a choice: both changed the value, one removed what the other changed, both added it, both sorted the list, or the list items have no names.',
  }),
  base: z.unknown().optional(),
  source: z.unknown().optional(),
  target: z.unknown().optional(),
  item: z.union([z.string(), z.number()]).optional().openapi({
    description: 'What names the changed list item, such as its date.',
  }),
});
