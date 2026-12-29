import {
  type CommitV2,
  type ObjectDescriptor,
  type ObjectResolver,
  type State,
  type VerifiedDecisionGraph,
  verifyCommitV2,
  verifyDecisionGraph,
} from '@t3x-dev/core';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import {
  transitionCommits,
  transitionDecisionLedger,
  transitionObjects,
} from '../schema-transition-commits';
import {
  findTransitionCommitReceipts,
  type TransitionCommandReceipt,
} from './transition-command-receipts';
import {
  decodeTransitionCommit,
  type RepositoryDecisionAuditEntry,
  resolveDecisionAuditRow,
  resolveStoredObject,
  TransitionCommitGraphIntegrityError,
} from './transition-commits';

/** States can be large, so only this many full rows are held at once. */
const FULL_ROWS_AT_ONCE = 10;

type Waiting = {
  descriptor: ObjectDescriptor;
  resolve: (bytes: Uint8Array | undefined) => void;
  reject: (error: unknown) => void;
};

/** Join object reads that are asked for together into one query, and keep the answers. */
class BatchedObjectReader implements ObjectResolver {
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

type CommitRecord = { commit: CommitV2; recordedAt: string };

export interface TransitionHistoryRow extends VerifiedDecisionGraph {
  digest: string;
  commit: CommitV2;
  recordedAt: string;
  /** Left out of summaries. */
  state?: State;
  audit: RepositoryDecisionAuditEntry | null;
  receipt: TransitionCommandReceipt | null;
}

/**
 * Read history for one request with a small, fixed number of queries per page.
 *
 * Every row checks its own Commit, Decision, Proposal and Effect. Full rows also
 * check their States and direct parents. Opening one Commit still verifies all of
 * its ancestors through `getVerifiedTransitionCommitGraph`.
 */
export class TransitionHistoryReader {
  private readonly commits = new Map<string, CommitRecord | null>();

  constructor(
    private readonly db: AnyDB,
    private readonly projectId: string
  ) {}

  /** Commit digests from `head`, nearest first, following every parent. */
  async walk(head: string, count: number): Promise<string[]> {
    await this.loadAncestors(head, count);
    const found: string[] = [];
    const seen = new Set<string>();
    const queue = [head];
    for (let next = 0; next < queue.length && found.length < count; next++) {
      const digest = queue[next]!;
      if (seen.has(digest)) continue;
      seen.add(digest);
      const record = await this.commit(digest);
      if (!record) continue;
      found.push(digest);
      queue.push(...record.commit.parents.map((parent) => parent.digest));
    }
    return found;
  }

  async commit(digest: string): Promise<CommitRecord | null> {
    if (!this.commits.has(digest)) await this.loadCommits([digest]);
    return this.commits.get(digest) ?? null;
  }

  async loadCommits(digests: string[]): Promise<void> {
    const missing = [...new Set(digests)].filter((digest) => !this.commits.has(digest));
    if (missing.length === 0) return;
    const rows = await this.db
      .select({
        digest: transitionCommits.digest,
        mediaType: transitionCommits.mediaType,
        createdAt: transitionCommits.createdAt,
        canonicalJson: transitionObjects.canonicalJson,
      })
      .from(transitionCommits)
      .innerJoin(transitionObjects, eq(transitionCommits.digest, transitionObjects.digest))
      .where(
        and(
          eq(transitionCommits.projectId, this.projectId),
          inArray(transitionCommits.digest, missing)
        )
      );
    for (const digest of missing) this.commits.set(digest, null);
    for (const row of rows)
      this.commits.set(
        row.digest,
        decodeTransitionCommit(row.digest, row.mediaType, row.canonicalJson, row.createdAt)
      );
  }

  async rows(digests: string[], summary: boolean): Promise<TransitionHistoryRow[]> {
    const result: TransitionHistoryRow[] = [];
    const size = summary ? Math.max(digests.length, 1) : FULL_ROWS_AT_ONCE;
    const reader = new BatchedObjectReader(this.db, this.projectId);
    for (let start = 0; start < digests.length; start += size) {
      const page = digests.slice(start, start + size);
      await this.loadCommits(page);
      const records = page.map((digest) => {
        const record = this.commits.get(digest);
        if (!record) throw new TransitionCommitGraphIntegrityError(digest);
        return { digest, ...record };
      });
      const [ledger, receipts] = await Promise.all([
        this.db
          .select()
          .from(transitionDecisionLedger)
          .where(
            and(
              eq(transitionDecisionLedger.projectId, this.projectId),
              inArray(
                transitionDecisionLedger.decisionDigest,
                records.map(({ commit }) => commit.decision.digest)
              )
            )
          ),
        findTransitionCommitReceipts(this.db, this.projectId, page),
      ]);
      const audits = new Map(ledger.map((row) => [row.decisionDigest, row]));
      result.push(
        ...(await Promise.all(
          records.map(async (record) => {
            const audit = audits.get(record.commit.decision.digest);
            const [graph, checked] = await Promise.all([
              summary ? this.summary(record, reader) : this.full(record, reader),
              audit ? resolveDecisionAuditRow(this.db, audit, reader) : null,
            ]);
            return {
              ...record,
              ...graph,
              audit: checked,
              receipt: receipts.get(record.digest) ?? null,
            };
          })
        ))
      );
      reader.clear();
    }
    return result;
  }

  /** Check the record of a Commit without reading the States it points to. */
  private async summary(
    { digest, commit }: { digest: string; commit: CommitV2 },
    reader: ObjectResolver
  ) {
    const stored = await resolveStoredObject(reader, commit.decision);
    const { decision, proposal, effect } = await verifyDecisionGraph(
      stored as VerifiedDecisionGraph['decision'],
      reader
    );
    if (
      decision.predicate.outcome === 'rejected' ||
      effect.result.digest !== commit.result.digest
    ) {
      throw new TransitionCommitGraphIntegrityError(digest);
    }
    return { decision, proposal, effect };
  }

  private async full(
    { digest, commit }: { digest: string; commit: CommitV2 },
    reader: ObjectResolver
  ) {
    const { decision, proposal, effect } = await verifyCommitV2(commit, reader);
    const state = await resolveStoredObject(reader, effect.result);
    if (state.schema !== 't3x/state/v1') throw new TransitionCommitGraphIntegrityError(digest);
    return { decision, proposal, effect, state };
  }

  /** One query finds the nearest ancestors, so a long line needs no query per Commit. */
  private async loadAncestors(head: string, count: number): Promise<void> {
    const rows = (await this.db.execute(sql`
      WITH RECURSIVE history(digest) AS (
        SELECT ${head}::text
        UNION
        SELECT parent.value ->> 'digest'
        FROM history
        JOIN transition_commits member
          ON member.project_id = ${this.projectId} AND member.digest = history.digest
        JOIN transition_objects object ON object.digest = member.digest
        CROSS JOIN LATERAL jsonb_array_elements(object.canonical_json::jsonb -> 'parents') parent
      )
      SELECT digest FROM history LIMIT ${count}
    `)) as unknown as { digest: string }[] | { rows: { digest: string }[] };
    await this.loadCommits((Array.isArray(rows) ? rows : rows.rows).map(({ digest }) => digest));
  }
}
