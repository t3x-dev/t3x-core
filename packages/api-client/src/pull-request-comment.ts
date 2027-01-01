import { z } from 'zod';

/** What people say about a pull request. It never stops a merge. */
export const PullRequestCommentSchema = z.object({
  id: z.string(),
  pull_request_number: z.number().int(),
  body: z.string(),
  author_id: z.string(),
  created_at: z.string(),
  /** Written by someone without access to the project. An AI does not get it as a request. */
  from_visitor: z.boolean().optional(),
  /** Written by an AI app or another machine. It is not what a person asked for. */
  from_app: z.boolean().optional(),
  /** The change it is about, as it was then. Null for the whole pull request. */
  about: z
    .object({
      change_id: z.string(),
      /** The section, then the place inside it. */
      node: z.string(),
      path: z.string(),
      /** The proposed value. Left out for a section, a list or a removed value. */
      value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
      commit: z.string(),
    })
    .nullable(),
  /** Null while it is open. */
  resolved: z.object({ by: z.string(), at: z.string() }).nullable(),
  /** The newest commit with a change that names this comment as its source. */
  answered: z.object({ commit: z.string(), by: z.string(), at: z.string() }).nullable(),
});
export type PullRequestComment = z.infer<typeof PullRequestCommentSchema>;

/** The comments that still wait on the open pull requests of one branch, for whoever works next. */
export const BranchCommentsSchema = z.object({ comments: z.array(PullRequestCommentSchema) });
export type BranchComments = z.infer<typeof BranchCommentsSchema>;
