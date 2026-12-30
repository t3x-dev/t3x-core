import {
  type CommitV2,
  type ObjectResolver,
  type State,
  type VerifiedDecisionGraph,
  verifyCommitV2,
  verifyDecisionGraph,
} from '@t3x-dev/core';
import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { transitionDecisionLedger } from '../schema-transition-commits';
import {
  findTransitionCommitReceipts,
  type TransitionCommandReceipt,
} from './transition-command-receipts';
import {
  loadTransitionCommits,
  type RepositoryDecisionAuditEntry,
  resolveDecisionAuditRow,
  resolveStoredObject,
  TransitionCommitGraphIntegrityError,
} from './transition-commits';
import { BatchedObjectReader, listAncestorDigests } from './transition-object-reader';

/** States can be large, so only this many full rows are held at once. */
const FULL_ROWS_AT_ONCE = 10;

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
 * check their States and direct parents. Opening one Commit also verifies its
 * ancestors, through `getVerifiedTransitionCommitGraph`.
 */
export class TransitionHistoryReader {
  private readonly commits = new Map<string, CommitRecord | null>();

  constructor(
    private readonly db: AnyDB,
    private readonly projectId: string
  ) {}

  /** Commit digests from `head`, nearest first, following every parent. */
  async walk(head: string, count: number): Promise<string[]> {
    await this.loadCommits(await listAncestorDigests(this.db, this.projectId, head, count));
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
    const rows = await loadTransitionCommits(this.db, this.projectId, missing);
    for (const digest of missing) this.commits.set(digest, rows.get(digest) ?? null);
  }

  /** Every Commit that `head` builds on, itself included, with the shortest way to it. */
  async distances(head: string): Promise<Map<string, number>> {
    await this.loadCommits(await listAncestorDigests(this.db, this.projectId, head));
    const found = new Map<string, number>();
    let level = [head];
    for (let distance = 0; level.length > 0; distance++) {
      const parents: string[] = [];
      for (const digest of level) {
        const record = found.has(digest) ? null : await this.commit(digest);
        if (!record) continue;
        found.set(digest, distance);
        parents.push(...record.commit.parents.map((parent) => parent.digest));
      }
      level = parents;
    }
    return found;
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
}
