import { z } from '@hono/zod-openapi';
import { MergeSchemaResolutionSchema } from '@t3x-dev/api-client';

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
