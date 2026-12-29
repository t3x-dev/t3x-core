import { z } from 'zod';

const actor = z.object({ kind: z.enum(['agent', 'human', 'service']), id: z.string() });

/** What was committed to a branch since one person last looked at it. */
export const StateSinceSchema = z.object({
  /** Who is asking, in the same form as the actors on commits. */
  person_id: z.string(),
  branch: z.string(),
  head: z.string().nullable(),
  /** Null on the first visit: there is nothing to compare with yet. */
  last_seen: z.object({ digest: z.string(), at: z.string() }).nullable(),
  /** Newest first. */
  commits: z.array(
    z.object({
      digest: z.string(),
      committed_at: z.string(),
      committed_by: actor.nullable(),
      decided_by: actor.nullable(),
    })
  ),
  /** False when the list stops before the version last seen. */
  complete: z.boolean(),
  /** Entries renamed or moved since then, oldest first. */
  moves: z.array(z.object({ from: z.string(), to: z.string() })),
});
export type StateSince = z.infer<typeof StateSinceSchema>;
