import { z } from 'zod';

/** The public project that a copy came from, as long as its owner takes changes from everyone. */
export const ProjectOriginalSchema = z.object({
  /** `owner/name`. */
  name: z.string(),
  /** How many places the copy changed since it was made, without what the original has merged. */
  changes: z.number().int(),
  /** The open pull request that already holds changes of this copy. */
  pull_request: z.number().int().nullable(),
  /** That pull request has everything that the copy changed. */
  up_to_date: z.boolean(),
  /** The changes in the form that a merge review uses. Only when asked for. */
  review: z.object({ nodes: z.array(z.unknown()), changes: z.array(z.unknown()) }).optional(),
});
export type ProjectOriginal = z.infer<typeof ProjectOriginalSchema>;

export const SentChangesSchema = z.object({ name: z.string(), number: z.number().int() });
