import type { ObjectDescriptor, ObjectResolver } from '@t3x-dev/core';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { transitionCommits, transitionObjects } from '../schema-transition-commits';

type Waiting = {
  descriptor: ObjectDescriptor;
  resolve: (bytes: Uint8Array | undefined) => void;
  reject: (error: unknown) => void;
};

/** Join object reads that are asked for together into one query, and keep the answers. */
export class BatchedObjectReader implements ObjectResolver {
  private readonly encoder = new TextEncoder();
  private readonly known = new Map<string, Promise<Uint8Array | undefined>>();
  private waiting: Waiting[] = [];

  constructor(
    private readonly db: AnyDB,
    private readonly projectId: string
  ) {}

  get(descriptor: ObjectDescriptor): Promise<Uint8Array | undefined> {
    const key = `${descriptor.kind}:${descriptor.digest}`;
    const known = this.known.get(key);
    if (known) return known;
    const read = new Promise<Uint8Array | undefined>((resolve, reject) => {
      if (this.waiting.length === 0) setImmediate(() => void this.flush());
      this.waiting.push({ descriptor, resolve, reject });
    });
    this.known.set(key, read);
    return read;
  }

  /** Forget everything read so far. */
  clear() {
    this.known.clear();
  }

  private async flush() {
    const batch = this.waiting;
    this.waiting = [];
    try {
      const digests = (commits: boolean) => [
        ...new Set(
          batch
            .filter(({ descriptor }) => (descriptor.kind === 'commit') === commits)
            .map(({ descriptor }) => descriptor.digest as string)
        ),
      ];
      const commits = digests(true);
      const others = digests(false);
      const columns = {
        digest: transitionObjects.digest,
        canonicalJson: transitionObjects.canonicalJson,
      };
      const [commitRows, otherRows] = await Promise.all([
        commits.length
          ? this.db
              .select(columns)
              .from(transitionCommits)
              .innerJoin(transitionObjects, eq(transitionCommits.digest, transitionObjects.digest))
              .where(
                and(
                  eq(transitionCommits.projectId, this.projectId),
                  inArray(transitionCommits.digest, commits)
                )
              )
          : [],
        others.length
          ? this.db.select(columns).from(transitionObjects).where(inArray(columns.digest, others))
          : [],
      ]);
      const inProject = new Map(commitRows.map((row) => [row.digest, row.canonicalJson]));
      const stored = new Map(otherRows.map((row) => [row.digest, row.canonicalJson]));
      for (const { descriptor, resolve } of batch) {
        const json = (descriptor.kind === 'commit' ? inProject : stored).get(descriptor.digest);
        resolve(json === undefined ? undefined : this.encoder.encode(json));
      }
    } catch (error) {
      for (const { reject } of batch) reject(error);
    }
  }
}

/** One query finds the nearest ancestors, `head` first, so a long line needs no query per Commit. */
export async function listAncestorDigests(
  db: AnyDB,
  projectId: string,
  head: string,
  count?: number
): Promise<string[]> {
  const rows = (await db.execute(sql`
    WITH RECURSIVE history(digest) AS (
      SELECT ${head}::text
      UNION
      SELECT parent.value ->> 'digest'
      FROM history
      JOIN transition_commits member
        ON member.project_id = ${projectId} AND member.digest = history.digest
      JOIN transition_objects object ON object.digest = member.digest
      CROSS JOIN LATERAL jsonb_array_elements(object.canonical_json::jsonb -> 'parents') parent
    )
    SELECT digest FROM history ${count === undefined ? sql`` : sql`LIMIT ${count}`}
  `)) as unknown as { digest: string }[] | { rows: { digest: string }[] };
  return (Array.isArray(rows) ? rows : rows.rows).map(({ digest }) => digest);
}
