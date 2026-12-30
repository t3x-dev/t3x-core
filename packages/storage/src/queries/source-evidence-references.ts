import { describeCommitV2 } from '@t3x-dev/core';
import type { EvidenceRef } from '@t3x-dev/transition';
import type { AnyDB } from '../adapters';
import { withLocalIds } from './project-import-ids';
import { listTransitionCommits } from './transition-commits';
import { TransitionHistoryReader } from './transition-history';

export interface ConversationSourceCommitReference {
  commitDigest: string;
  recordedAt: Date;
  intent: string | null;
  evidence: EvidenceRef[];
}

function claimEvidence(claim: { mode: string; evidence?: readonly EvidenceRef[] }): EvidenceRef[] {
  return claim.mode === 'unspecified' ? [] : [...(claim.evidence ?? [])];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isEvidenceRef(value: unknown): value is EvidenceRef {
  if (!isRecord(value) || !isRecord(value.resource) || !isRecord(value.locator)) return false;
  return (
    typeof value.resource.uri === 'string' &&
    typeof value.resource.mediaType === 'string' &&
    typeof value.resource.digest === 'string' &&
    typeof value.locator.scheme === 'string' &&
    'value' in value.locator
  );
}

function collectStatementEvidence(value: unknown, found: EvidenceRef[] = []): EvidenceRef[] {
  if (isEvidenceRef(value)) {
    found.push(value);
    return found;
  }
  if (Array.isArray(value)) {
    for (const member of value) collectStatementEvidence(member, found);
  } else if (isRecord(value)) {
    for (const member of Object.values(value)) collectStatementEvidence(member, found);
  }
  return found;
}

function conversationEvidencePrefix(projectId: string, conversationId: string): string {
  return `t3x://projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}`;
}

function uniqueEvidence(refs: readonly EvidenceRef[]): EvidenceRef[] {
  const seen = new Set<string>();
  return refs.filter((reference) => {
    const identity = JSON.stringify(reference);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

export async function listConversationCommitReferences(
  db: AnyDB,
  projectId: string,
  conversationId: string
): Promise<ConversationSourceCommitReference[]> {
  const prefix = conversationEvidencePrefix(projectId, conversationId);
  const references: ConversationSourceCommitReference[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const commits = await listTransitionCommits(db, projectId, { limit: pageSize, offset });
    const digests = commits.map(({ commit }) => describeCommitV2(commit).digest);
    const rows = await new TransitionHistoryReader(db, projectId).rows(digests, true);
    // An imported project has its own ids for the conversations that its versions quote.
    const quoted = await withLocalIds(
      db,
      projectId,
      rows.map(({ proposal, audit }) => [
        ...claimEvidence(proposal.predicate.intent),
        ...claimEvidence(proposal.predicate.rationale),
        ...(audit?.observations.flatMap((observation) =>
          collectStatementEvidence(observation.statement.predicate)
        ) ?? []),
      ])
    );
    for (const [index, { digest, recordedAt, proposal }] of rows.entries()) {
      const evidence = uniqueEvidence(quoted[index]!).filter(
        (reference) =>
          reference.resource.uri === prefix || reference.resource.uri.startsWith(`${prefix}/`)
      );
      if (evidence.length === 0) continue;
      references.push({
        commitDigest: digest,
        recordedAt: new Date(recordedAt),
        intent:
          proposal.predicate.intent.mode === 'unspecified' ? null : proposal.predicate.intent.value,
        evidence,
      });
    }
    if (commits.length < pageSize) break;
  }
  return references.sort(
    (left, right) =>
      right.recordedAt.getTime() - left.recordedAt.getTime() ||
      right.commitDigest.localeCompare(left.commitDigest)
  );
}

export async function hasConversationSourceCommitReferences(
  db: AnyDB,
  projectId: string,
  conversationId: string
): Promise<boolean> {
  return (await listConversationCommitReferences(db, projectId, conversationId)).length > 0;
}
