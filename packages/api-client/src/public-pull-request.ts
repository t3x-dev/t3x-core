import { z } from 'zod';
import { PullRequestCommentSchema } from './pull-request-comment';

const PublicPullRequestSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  status: z.enum(['draft', 'open', 'checking', 'ready', 'blocked', 'merged', 'closed']),
  source_branch: z.string(),
  target_branch: z.string(),
  /** `@name`, or what kind of account it is. Never an account id. */
  author: z.string(),
  updated_at: z.string(),
});
export type PublicPullRequest = z.infer<typeof PublicPullRequestSchema>;

export const PublicPullRequestPageSchema = z.object({
  pull_requests: z.array(PublicPullRequestSchema),
  counts: z.object({ open: z.number().int(), done: z.number().int() }),
  next_before: z.number().int().nullable(),
});

/** One pull request as a visitor of a public project reads it. */
export const PublicPullRequestDetailSchema = PublicPullRequestSchema.extend({
  description: z.string(),
  created_at: z.string(),
  /** What it changes, in the form that the merge review uses. Null when it cannot be compared. */
  review: z.object({ nodes: z.array(z.unknown()), changes: z.array(z.unknown()) }).nullable(),
  /** How many changes it makes to the schema. */
  schema_changes: z.number().int(),
  comments: z.array(PullRequestCommentSchema),
  can_comment: z.boolean(),
});
export type PublicPullRequestDetail = z.infer<typeof PublicPullRequestDetailSchema>;
