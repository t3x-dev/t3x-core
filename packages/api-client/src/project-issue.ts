import { z } from 'zod';

/** What an issue is about: an entry of the project, as it was called in one commit. */
const about = z.object({
  path: z.string(),
  branch: z.string(),
  commit: z.string(),
  /** The value when the issue was raised. Left out for a section. */
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
});

export const ProjectIssueSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  body: z.string(),
  status: z.enum(['open', 'closed']),
  /** Null when it is about the whole project. */
  about: about.nullable(),
  author_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type ProjectIssue = z.infer<typeof ProjectIssueSchema>;

export const ProjectIssuePageSchema = z.object({
  issues: z.array(ProjectIssueSchema),
  counts: z.object({ open: z.number().int(), closed: z.number().int() }),
  /** Pass it as `before` to read older issues. */
  next_before: z.number().int().nullable(),
});
export type ProjectIssuePage = z.infer<typeof ProjectIssuePageSchema>;

export const ProjectIssueDetailSchema = ProjectIssueSchema.extend({
  /** The same entry today, also after it moved. Its path is null when the branch no longer has it. */
  now: about.omit({ branch: true }).extend({ path: z.string().nullable() }).nullable(),
  events: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['answer', 'closed', 'reopened']),
      body: z.string(),
      pull_request_number: z.number().int().nullable(),
      actor_id: z.string(),
      created_at: z.string(),
    })
  ),
  /** Pull requests that say "Fixes" with the number of this issue. */
  fixed_by: z.array(z.object({ number: z.number().int(), title: z.string(), status: z.string() })),
  /** This person may answer. */
  can_answer: z.boolean(),
  /** This person may close the open issue, or reopen the closed one. */
  can_change_status: z.boolean(),
});
export type ProjectIssueDetail = z.infer<typeof ProjectIssueDetailSchema>;
