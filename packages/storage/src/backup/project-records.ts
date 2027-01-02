/** Everything a project file carries, read from one project and written into another. */

import { createHash, randomUUID } from 'node:crypto';
import {
  computeTurnHash,
  generateConversationId,
  generateMaterialId,
  type ObjectDescriptor,
  parseSerializedTransitionObject,
} from '@t3x-dev/core';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import {
  type ConversationReader,
  IMPORTED_LIBRARY_SCHEMA,
  importedActorId,
  listRepositoryObjectAddresses,
  ownConversations,
  proposePageDesign,
} from '../queries';
import { inParts, localized } from '../queries/project-import-ids';
import {
  branches,
  changeSources,
  conversations,
  pageDesigns,
  requestNotes,
  savedDraftMoves,
  turns,
  yschemaArtifacts,
  yschemaArtifactVersions,
  yschemaCompositionSnapshots,
} from '../schema';
import { statePresentations } from '../schema-presentations';
import {
  projectImportIds,
  transitionCommandReceipts,
  transitionCommits,
  transitionDecisionLedger,
  transitionObjects,
  transitionProposalMemberships,
  transitionProposalPreparations,
  transitionStatementMemberships,
} from '../schema-transition-commits';
import { apiKeys, materialFiles, materials, users } from '../schema-trees';
import type { ArchiveRepositoryRecord } from './archive-repository-graph';

type Insert<T extends { $inferInsert: unknown }> = T['$inferInsert'];
/** A stored row as it travels: without the project it was in, and with dates as text. */
type Travelling<T, Left extends string = never> = {
  [K in keyof T as K extends Left | 'projectId' ? never : K]: T[K] extends Date | null | undefined
    ? Exclude<T[K], Date> | string
    : T[K];
};

export type ConversationEntry = Pick<
  Travelling<Insert<typeof conversations>>,
  'conversationId' | 'title' | 'alias' | 'createdAt'
>;
export type TurnEntry = Travelling<Insert<typeof turns>>;
export type MaterialEntry = Travelling<Insert<typeof materials>, 'createdBy'> & {
  /** An AI tool added it, not a person. */
  addedByAgent: boolean;
};
export interface MaterialFileEntry {
  materialId: string;
  bytes: Uint8Array;
}
export type ChangeSourceEntry = Travelling<Insert<typeof changeSources>, 'confirmedBy'> & {
  confirmedBy: string | null;
};
export type DraftMovesEntry = Omit<typeof savedDraftMoves.$inferSelect, 'projectId'>;
export type RequestNoteEntry = Omit<typeof requestNotes.$inferSelect, 'projectId' | 'removedAt'> & {
  removedAt: string | null;
};
export interface VersionEntry {
  digest: string;
  mediaType: string;
  number: number;
  recordedAt: string;
}
export type DecisionEntry = Travelling<Insert<typeof transitionDecisionLedger>, 'importedAs'> & {
  /** The name of the person, or of the kind of app, that decided. */
  decidedBy: string;
};
export type ProposalEntry = Travelling<Insert<typeof transitionProposalMemberships>> & {
  preparation: { canonicalJson: string; digest: string; reducedDigest?: string | null } | null;
  statements: Travelling<Insert<typeof transitionStatementMemberships>, 'transitionId'>[];
  receipts: (Travelling<Insert<typeof transitionCommandReceipts>, 'transitionId' | 'actorId'> & {
    actor: string;
  })[];
};
export type SchemaEntry = Travelling<Insert<typeof yschemaCompositionSnapshots>, 'snapshotId'>;
export type PresentationEntry = Travelling<Insert<typeof statePresentations>, 'createdBy'>;

type IdKind = Exclude<Insert<typeof projectImportIds>['kind'], 'schema'>;
export interface EarlierIdEntry {
  kind: IdKind;
  id: string;
  earlierId: string;
}

export interface ProjectRecords {
  conversations: ConversationEntry[];
  turns: TurnEntry[];
  materials: MaterialEntry[];
  materialFiles: MaterialFileEntry[];
  changeSources: ChangeSourceEntry[];
  /** What each committed edit moved, where the edit itself cannot say so. */
  draftMoves: DraftMovesEntry[];
  /** The words behind the committed edits, as the bytes whose digests the commits name. */
  requestNotes: RequestNoteEntry[];
  graph: ArchiveRepositoryRecord[];
  versions: VersionEntry[];
  decisions: DecisionEntry[];
  proposals: ProposalEntry[];
  schemas: SchemaEntry[];
  presentations: PresentationEntry[];
  pageDesign: string | null;
  /** Ids that the same things had in a T3X the project was in before. Old versions name those. */
  earlierIds: EarlierIdEntry[];
}

export interface CollectedProjectRecords extends ProjectRecords {
  /** Conversations of other people. The file says how many there are, and nothing else. */
  conversationsLeftOut: number;
}

function travelling<T extends Record<string, unknown>>(row: T, ...left: string[]) {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([key]) => key !== 'projectId' && !left.includes(key))
      .map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])
  );
}

/** Every object that the given ones point to, directly or through others. */
async function readObjects(db: AnyDB, digests: Iterable<string>) {
  const objects = new Map<string, Extract<ArchiveRepositoryRecord, { record: 'object' }>>();
  const asked = new Set<string>();
  let wanted = [...new Set(digests)];
  while (wanted.length) {
    for (const digest of wanted) asked.add(digest);
    const rows = await inParts(wanted, (part) =>
      db.select().from(transitionObjects).where(inArray(transitionObjects.digest, part))
    );
    const next = new Set<string>();
    const follow = (value: unknown): void => {
      if (value === null || typeof value !== 'object') return;
      if (!Array.isArray(value)) {
        const { kind, schema, digest } = value as Partial<ObjectDescriptor>;
        if (kind && typeof schema === 'string' && typeof digest === 'string' && !asked.has(digest))
          next.add(digest);
      }
      for (const part of Object.values(value)) follow(part);
    };
    for (const { digest, kind, schema, canonicalJson } of rows) {
      const descriptor = { kind, schema, digest } as ObjectDescriptor;
      objects.set(digest, { record: 'object', descriptor, canonicalJson });
      // The content of a State is what people wrote. It points to nothing.
      if (kind !== 'state') follow(parseSerializedTransitionObject(canonicalJson));
    }
    wanted = [...next];
  }
  return objects;
}

/** The names to write next to approvals, because account ids mean nothing in another T3X. */
async function actorNames(db: AnyDB, actors: { kind: string; id: string }[]) {
  const after = (prefix: string) => [
    ...new Set(
      actors.flatMap(({ id }) => (id.startsWith(prefix) ? [id.slice(prefix.length)] : []))
    ),
  ];
  const [people, apps] = await Promise.all([
    inParts(after('user:'), (ids) =>
      db
        .select({ id: users.id, name: users.name, username: users.username })
        .from(users)
        .where(inArray(users.id, ids))
    ),
    inParts([...after('agent:api-key:'), ...after('service:api-key:')], (ids) =>
      db
        .select({ id: apiKeys.id, name: apiKeys.name })
        .from(apiKeys)
        .where(inArray(apiKeys.id, ids))
    ),
  ]);
  const names = new Map<string, string | null>([
    ...people.map(({ id, name, username }) => [`user:${id}`, name || username] as const),
    ...apps.flatMap(({ id, name }) => [
      [`agent:api-key:${id}`, name] as const,
      [`service:api-key:${id}`, name] as const,
    ]),
  ]);
  return ({ kind, id }: { kind: string; id: string }) => {
    if (id.startsWith('imported:')) return id.slice('imported:'.length);
    return names.get(id) || (kind === 'human' ? 'A person' : 'An app');
  };
}

/**
 * Read what this person may take along. Run it in one read-only snapshot.
 *
 * Only what is part of a saved version goes in. Drafts, open proposals, members, keys, settings
 * and other people's conversations stay behind.
 */
export async function collectProjectRecords(
  db: AnyDB,
  projectId: string,
  reader: ConversationReader | undefined
): Promise<CollectedProjectRecords> {
  const ofProject = <T extends { projectId: typeof conversations.projectId }>(table: T) =>
    eq(table.projectId, projectId);
  const [allConversations] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(conversations)
    .where(ofProject(conversations));
  const conversationRows = await db
    .select({
      conversationId: conversations.conversationId,
      title: conversations.title,
      alias: conversations.alias,
      createdAt: conversations.createdAt,
    })
    .from(conversations)
    .where(and(ofProject(conversations), ownConversations(reader)))
    .orderBy(asc(conversations.createdAt), asc(conversations.conversationId));
  const turnRows = await db
    .select({ turn: turns })
    .from(turns)
    .innerJoin(conversations, eq(conversations.conversationId, turns.conversationId))
    .where(and(eq(turns.projectId, projectId), ownConversations(reader)))
    .orderBy(asc(turns.createdAt), asc(turns.turnHash));
  const materialRows = await db
    .select()
    .from(materials)
    .where(eq(materials.projectId, projectId))
    .orderBy(asc(materials.createdAt), asc(materials.id));
  const fileRows = await db
    .select({ materialId: materialFiles.materialId, bytes: materialFiles.bytes })
    .from(materialFiles)
    .innerJoin(materials, eq(materials.id, materialFiles.materialId))
    .where(eq(materials.projectId, projectId))
    .orderBy(asc(materialFiles.materialId));

  const commitRows = await db
    .select()
    .from(transitionCommits)
    .where(eq(transitionCommits.projectId, projectId));
  const commits = commitRows.map(({ digest }) => digest);
  const numbers = new Map(
    (
      await inParts(commits, async (part) => [
        ...(await listRepositoryObjectAddresses(db, projectId, 'commit', part)),
      ])
    ).map(([digest, number]) => [digest, Number(number)])
  );
  const branchRows = await db
    .select({ name: branches.name, head: branches.headCommitHash })
    .from(branches)
    .where(eq(branches.projectId, projectId))
    .orderBy(asc(branches.name));

  // Only proposals that became a version. The others are still someone's draft.
  const transitionIds = (
    await inParts(commits, (part) =>
      db
        .select({ id: transitionCommandReceipts.transitionId })
        .from(transitionCommandReceipts)
        .where(
          and(
            eq(transitionCommandReceipts.projectId, projectId),
            eq(transitionCommandReceipts.action, 'commit'),
            inArray(transitionCommandReceipts.resultDigest, part)
          )
        )
    )
  ).map(({ id }) => id);
  const [proposalRows, statementRows, receiptRows] = await Promise.all([
    inParts(transitionIds, (part) =>
      db
        .select({
          row: transitionProposalMemberships,
          preparation: {
            canonicalJson: transitionProposalPreparations.canonicalJson,
            digest: transitionProposalPreparations.digest,
            reducedDigest: transitionProposalPreparations.reducedDigest,
          },
        })
        .from(transitionProposalMemberships)
        .leftJoin(
          transitionProposalPreparations,
          eq(
            transitionProposalPreparations.transitionId,
            transitionProposalMemberships.transitionId
          )
        )
        .where(inArray(transitionProposalMemberships.transitionId, part))
    ),
    inParts(transitionIds, (part) =>
      db
        .select()
        .from(transitionStatementMemberships)
        .where(inArray(transitionStatementMemberships.transitionId, part))
    ),
    inParts(transitionIds, (part) =>
      db
        .select()
        .from(transitionCommandReceipts)
        .where(inArray(transitionCommandReceipts.transitionId, part))
    ),
  ]);

  const objects = await readObjects(db, [
    ...commits,
    ...proposalRows.flatMap(({ row }) => [row.proposalDigest, row.effectDigest]),
    ...statementRows.map((row) => row.statementDigest),
    ...receiptRows.map((row) => row.resultDigest),
  ]);
  const decisionDigests = commits.map(
    (digest) => JSON.parse(objects.get(digest)!.canonicalJson).decision.digest as string
  );
  const decisionRows = await inParts(decisionDigests, (part) =>
    db
      .select()
      .from(transitionDecisionLedger)
      .where(
        and(
          eq(transitionDecisionLedger.projectId, projectId),
          inArray(transitionDecisionLedger.decisionDigest, part)
        )
      )
  );

  const workspaces = new Set(proposalRows.map(({ row }) => row.workspaceId));
  const sourceRows = await inParts([...workspaces], (part) =>
    db
      .select()
      .from(changeSources)
      .where(and(eq(changeSources.projectId, projectId), inArray(changeSources.workspaceId, part)))
  );
  const moveRows = await inParts([...workspaces], (part) =>
    db
      .select()
      .from(savedDraftMoves)
      .where(
        and(eq(savedDraftMoves.projectId, projectId), inArray(savedDraftMoves.workspaceId, part))
      )
  );
  const noteRows = await inParts([...workspaces], (part) =>
    db
      .select()
      .from(requestNotes)
      .where(and(eq(requestNotes.projectId, projectId), inArray(requestNotes.workspaceId, part)))
  );
  const committedActions = new Set(
    proposalRows.flatMap(({ row, preparation }) => {
      const saved = preparation && JSON.parse(preparation.canonicalJson);
      const actions: { actionId: string }[] = saved?.ledger?.actions ?? [];
      return actions.map(({ actionId }) => JSON.stringify([row.workspaceId, actionId]));
    })
  );
  const isCommitted = (row: { workspaceId: string; actionId: string }) =>
    committedActions.has(JSON.stringify([row.workspaceId, row.actionId]));
  const keptSources = sourceRows.filter(isCommitted);
  const [schemaRows, presentationRows, [design]] = await Promise.all([
    db
      .select()
      .from(yschemaCompositionSnapshots)
      .where(eq(yschemaCompositionSnapshots.projectId, projectId)),
    db.select().from(statePresentations).where(eq(statePresentations.projectId, projectId)),
    db
      .select({ source: pageDesigns.source })
      .from(pageDesigns)
      .where(and(eq(pageDesigns.projectId, projectId), eq(pageDesigns.status, 'approved'))),
  ]);

  const nameOf = await actorNames(db, [
    ...decisionRows.map((row) => ({ kind: row.actorKind, id: row.actorId })),
    ...receiptRows.map((row) => ({ kind: row.actorKind, id: row.actorId })),
    ...keptSources.flatMap((row) =>
      row.confirmedBy ? [{ kind: 'human', id: row.confirmedBy }] : []
    ),
    ...noteRows.flatMap((row) => (row.removedBy ? [{ kind: 'human', id: row.removedBy }] : [])),
  ]);
  const saved = new Set(commits);
  const travels: Record<IdKind, Set<string>> = {
    project: new Set([projectId]),
    conversation: new Set(conversationRows.map((row) => row.conversationId)),
    turn: new Set(turnRows.map(({ turn }) => turn.turnHash)),
    material: new Set(materialRows.map((row) => row.id)),
    transition: new Set(transitionIds),
    workspace: workspaces,
  };
  const importRows = await db
    .select()
    .from(projectImportIds)
    .where(eq(projectImportIds.projectId, projectId))
    .orderBy(asc(projectImportIds.kind), asc(projectImportIds.sourceId));
  return {
    conversationsLeftOut: (allConversations?.count ?? 0) - conversationRows.length,
    conversations: conversationRows.map((row) => travelling(row)) as ConversationEntry[],
    turns: turnRows.map(({ turn }) => travelling(turn)) as TurnEntry[],
    materials: materialRows.map((row) => ({
      ...travelling(row, 'createdBy'),
      addedByAgent: row.createdBy?.startsWith('agent:') ?? false,
    })) as MaterialEntry[],
    materialFiles: fileRows,
    changeSources: keptSources.map((row) => ({
      ...travelling(row, 'confirmedBy'),
      confirmedBy: row.confirmedBy && nameOf({ kind: 'human', id: row.confirmedBy }),
    })) as ChangeSourceEntry[],
    draftMoves: moveRows
      .filter(isCommitted)
      .map(({ workspaceId, actionId, moves }) => ({ workspaceId, actionId, moves })),
    requestNotes: noteRows
      .filter(isCommitted)
      .map(({ workspaceId, actionId, digest, note, removedBy, removedAt }) => ({
        workspaceId,
        actionId,
        digest,
        note,
        removedBy: removedBy && nameOf({ kind: 'human', id: removedBy }),
        removedAt: removedAt && removedAt.toISOString(),
      })),
    graph: [
      ...objects.values(),
      ...commits.map((digest) => ({ record: 'commit' as const, digest })),
      ...branchRows.map(({ name, head }) => ({ record: 'ref' as const, name, head })),
    ],
    versions: commitRows
      .map(({ digest, mediaType, createdAt }) => ({
        digest,
        mediaType,
        number: numbers.get(digest)!,
        recordedAt: createdAt.toISOString(),
      }))
      .sort((left, right) => left.number - right.number),
    decisions: decisionRows.map((row) => ({
      ...travelling(row, 'importedAs'),
      decidedBy: row.importedAs ?? nameOf({ kind: row.actorKind, id: row.actorId }),
    })) as DecisionEntry[],
    proposals: proposalRows.map(({ row, preparation }) => ({
      ...travelling(row),
      preparation,
      statements: statementRows
        .filter(({ transitionId }) => transitionId === row.transitionId)
        .map((statement) => travelling(statement, 'transitionId')),
      receipts: receiptRows
        .filter(({ transitionId }) => transitionId === row.transitionId)
        .map((receipt) => ({
          ...travelling(receipt, 'transitionId', 'actorId'),
          actor: nameOf({ kind: receipt.actorKind, id: receipt.actorId }),
        })),
    })) as ProposalEntry[],
    schemas: [
      ...(schemaRows.map((row) => travelling(row, 'snapshotId')) as SchemaEntry[]),
      ...(await librarySchemas(db, proposalRows)),
    ],
    presentations: presentationRows
      .filter((row) => saved.has(row.commitDigest))
      .map((row) => travelling(row, 'createdBy')) as PresentationEntry[],
    pageDesign: design?.source ?? null,
    earlierIds: importRows.flatMap(({ kind, localId, sourceId }) =>
      kind !== 'schema' && travels[kind].has(localId)
        ? [{ kind, id: localId, earlierId: sourceId }]
        : []
    ),
  };
}

/** Schemas from the library that versions use. Another T3X may not have them, so they go along. */
async function librarySchemas(
  db: AnyDB,
  proposals: { preparation: { canonicalJson: string } | null }[]
): Promise<SchemaEntry[]> {
  const wanted = new Map<string, { name: string; version: string; hash: string }>();
  for (const { preparation } of proposals) {
    const bindings = preparation && JSON.parse(preparation.canonicalJson).schemaBindings;
    if (!Array.isArray(bindings)) continue;
    for (const { compositionId, canonicalName: name, version, schemaHash: hash } of bindings)
      if (!compositionId && name && version && hash)
        wanted.set(JSON.stringify([name, version]), { name, version, hash });
  }
  const found: SchemaEntry[] = [];
  for (const { name, version, hash } of wanted.values()) {
    const [stored] = await db
      .select({
        artifactHash: yschemaArtifactVersions.artifactHash,
        manifest: yschemaArtifactVersions.manifestJson,
        createdAt: yschemaArtifactVersions.createdAt,
      })
      .from(yschemaArtifactVersions)
      .innerJoin(
        yschemaArtifacts,
        eq(yschemaArtifacts.artifactId, yschemaArtifactVersions.artifactId)
      )
      .where(
        and(eq(yschemaArtifacts.canonicalName, name), eq(yschemaArtifactVersions.version, version))
      );
    if (!stored?.manifest.schema) continue;
    found.push({
      compositionId: name,
      compositionRevision: found.filter(({ compositionId }) => compositionId === name).length + 1,
      compositionHash: stored.artifactHash,
      compiledSchemaHash: hash,
      compilerVersion: IMPORTED_LIBRARY_SCHEMA,
      manifestJson: {},
      schemaJson: stored.manifest.schema as Record<string, unknown>,
      renderPlanJson: [],
      originsJson: {},
      createdAt: stored.createdAt.toISOString(),
    });
  }
  return found;
}

/** The file names something it does not hold, or names it twice. */
export class ProjectRecordsError extends Error {}

/** The id here of everything the file names. `null` is something this project has let go. */
class LocalIds {
  private readonly known = new Map<string, string | null>();
  private readonly rows: Insert<typeof projectImportIds>[] = [];

  constructor(private readonly projectId: string) {}

  /** Null when the thing is not here, and undefined when it is new. */
  find(kind: IdKind, id: string) {
    return this.known.get(JSON.stringify([kind, id]));
  }

  get(kind: IdKind, id: string) {
    const found = this.find(kind, id);
    if (found === undefined)
      throw new ProjectRecordsError(`The file names a ${kind} that it does not hold.`);
    return found;
  }

  /** The id of something that has to be here. */
  require(kind: IdKind, id: string) {
    const found = this.get(kind, id);
    if (!found) throw new ProjectRecordsError(`The file names a ${kind} that it does not hold.`);
    return found;
  }

  add(kind: IdKind, sourceId: string, localId: string) {
    if (this.find(kind, sourceId) !== undefined)
      throw new ProjectRecordsError(`The file holds the same ${kind} twice.`);
    this.match(kind, sourceId, localId);
    return localId;
  }

  match(kind: IdKind, sourceId: string, localId: string | null) {
    this.known.set(JSON.stringify([kind, sourceId]), localId);
    if (localId && localId !== sourceId)
      this.rows.push({ projectId: this.projectId, kind, sourceId, localId });
  }

  /** Remember them, so that saved versions and a later file find the same things again. */
  async save(tx: AnyDB, earlier: readonly EarlierIdEntry[]) {
    for (const { kind, id, earlierId } of earlier) {
      const localId = this.get(kind, id);
      if (this.find(kind, earlierId) === undefined) this.match(kind, earlierId, localId);
    }
    await inParts(this.rows, async (part) => {
      await tx.insert(projectImportIds).values(part).onConflictDoNothing();
      return [];
    });
  }
}

export interface ProjectRecordsTarget {
  projectId: string;
  owner: ConversationReader;
  /** The project that the file was made from. */
  sourceProjectId: string;
}

/**
 * Write the records into a project that was just created, in the same transaction.
 *
 * Conversations, sources and proposals get new ids, so a file never points at anything that this
 * T3X already holds. Versions keep their identity, because it is computed from their content.
 */
export async function insertProjectRecords(
  tx: AnyDB,
  target: ProjectRecordsTarget,
  records: ProjectRecords
): Promise<void> {
  const { projectId, owner } = target;
  const ids = new LocalIds(projectId);
  ids.add('project', target.sourceProjectId, projectId);
  await writeRecords(tx, target, records, ids);
  await keepVersionNumbers(tx, projectId, records.versions);
  for (const record of records.graph)
    if (record.record === 'ref') await placeBranch(tx, projectId, record.name, record.head);
  // A design came from outside, so a person here approves it before it is used.
  if (records.pageDesign !== null)
    await proposePageDesign(tx, {
      projectId,
      digest: `sha256:${createHash('sha256').update(records.pageDesign, 'utf8').digest('hex')}`,
      source: records.pageDesign,
      createdBy: owner ? `user:${owner.id}` : 'human:local-user',
    });
  await ids.save(tx, records.earlierIds);
}

export interface BranchOutcome {
  name: string;
  /**
   * `apart`: the versions are here, on the branch `keptAs`. Someone has to bring them together with
   * the branch of the same name, because both have moved on, or because it needs an approval.
   */
  outcome: 'added' | 'moved' | 'unchanged' | 'apart';
  keptAs: string;
  head: string | null;
  previousHead: string | null;
}

export interface AddedProjectRecords {
  versions: number;
  conversations: number;
  files: number;
  branches: BranchOutcome[];
}

/**
 * Bring what a file has and this project does not have yet, in one transaction.
 *
 * Nothing that is already here changes: not a version, its approval, a conversation or a source,
 * and what was deleted here stays deleted. A branch only moves forward along its own history, and
 * only when `mayMove` allows it. Everything else goes to a branch of its own.
 */
export async function addProjectRecords(
  tx: AnyDB,
  target: ProjectRecordsTarget,
  records: ProjectRecords,
  mayMove: (branch: string) => Promise<boolean>
): Promise<AddedProjectRecords> {
  const { projectId } = target;
  // Nobody commits to these branches until this is done.
  const branchRows = await tx
    .select({ name: branches.name, head: branches.headCommitHash })
    .from(branches)
    .where(eq(branches.projectId, projectId))
    .for('update');
  const stored = new Set(
    (
      await tx
        .select({ digest: transitionCommits.digest })
        .from(transitionCommits)
        .where(eq(transitionCommits.projectId, projectId))
    ).map(({ digest }) => digest)
  );
  if (stored.size && !records.versions.some(({ digest }) => stored.has(digest)))
    throw new ProjectRecordsError('This file is from another project. Import it as a new one.');

  const ids = await matchExisting(tx, target, records);
  const isNew = (kind: IdKind, id: string) => ids.find(kind, id) === undefined;
  const versions = records.versions.filter(({ digest }) => !stored.has(digest));
  const fresh = new Set(versions.map(({ digest }) => digest));
  const decisions = new Set(
    records.graph.flatMap((record) =>
      record.record === 'object' && fresh.has(record.descriptor.digest)
        ? [JSON.parse(record.canonicalJson).decision.digest as string]
        : []
    )
  );
  const ledger = new Set(
    (
      await inParts([...decisions], (part) =>
        tx
          .select({ digest: transitionDecisionLedger.decisionDigest })
          .from(transitionDecisionLedger)
          .where(
            and(
              eq(transitionDecisionLedger.projectId, projectId),
              inArray(transitionDecisionLedger.decisionDigest, part)
            )
          )
      )
    ).map(({ digest }) => digest)
  );
  const conversationsToAdd = records.conversations.filter((row) =>
    isNew('conversation', row.conversationId)
  );
  const materialsToAdd = records.materials.filter((row) => isNew('material', row.id));
  const added = new Set(materialsToAdd.map(({ id }) => id));
  const proposals = records.proposals.filter(
    (row) =>
      isNew('transition', row.transitionId) &&
      // Only what led to a new version. Nothing can be said about one that is already here.
      row.receipts.some(
        ({ action, resultDigest }) => action === 'commit' && fresh.has(resultDigest)
      ) &&
      row.receipts.every(
        ({ resultDigest }) => !stored.has(resultDigest) && !ledger.has(resultDigest)
      )
  );
  const workspaces = new Set(proposals.map(({ workspaceId }) => workspaceId));
  await writeRecords(
    tx,
    target,
    {
      ...records,
      conversations: conversationsToAdd,
      turns: records.turns.filter(
        (row) =>
          isNew('turn', row.turnHash) && ids.find('conversation', row.conversationId) !== null
      ),
      materials: materialsToAdd,
      materialFiles: records.materialFiles.filter(({ materialId }) => added.has(materialId)),
      versions,
      decisions: records.decisions.filter(
        ({ decisionDigest }) => decisions.has(decisionDigest) && !ledger.has(decisionDigest)
      ),
      proposals,
      changeSources: records.changeSources.filter((row) => workspaces.has(row.workspaceId)),
      draftMoves: records.draftMoves.filter((row) => workspaces.has(row.workspaceId)),
      requestNotes: records.requestNotes.filter((row) => workspaces.has(row.workspaceId)),
      schemas: await newSchemas(tx, projectId, records.schemas),
      presentations: records.presentations.filter((row) => fresh.has(row.commitDigest)),
    },
    ids
  );
  await ids.save(
    tx,
    records.earlierIds.filter(({ kind, id }) => !isNew(kind, id))
  );

  const parents = await readParents(tx, projectId);
  const includes = (head: string, wanted: string) => {
    const seen = new Set<string>();
    const open = [head];
    for (let digest = open.pop(); digest; digest = open.pop()) {
      if (digest === wanted) return true;
      if (seen.has(digest)) continue;
      seen.add(digest);
      open.push(...(parents.get(digest) ?? []));
    }
    return false;
  };
  const heads = new Map(branchRows.map(({ name, head }) => [name, head]));
  const outcomes: BranchOutcome[] = [];
  for (const record of records.graph) {
    if (record.record !== 'ref') continue;
    const { name, head } = record;
    const previousHead = heads.get(name) ?? null;
    const result = (outcome: BranchOutcome['outcome'], keptAs = name) =>
      outcomes.push({ name, outcome, keptAs, head, previousHead });
    if (!heads.has(name)) {
      // A branch without a new version was deleted here.
      if (!head || !fresh.has(head)) continue;
      await placeBranch(tx, projectId, name, head);
      result('added');
    } else if (!head || (previousHead && includes(previousHead, head))) result('unchanged');
    else if ((!previousHead || includes(head, previousHead)) && (await mayMove(name))) {
      await placeBranch(tx, projectId, name, head);
      result('moved');
    } else {
      const same = [...heads].find(
        ([other, at]) => at === head && other.startsWith(`${name}-imported`)
      );
      let keptAs = same?.[0] ?? `${name}-imported`;
      for (let next = 2; !same && heads.has(keptAs); next++) keptAs = `${name}-imported-${next}`;
      if (!same) await placeBranch(tx, projectId, keptAs, head);
      heads.set(keptAs, head);
      result('apart', keptAs);
    }
  }
  return {
    versions: versions.length,
    conversations: conversationsToAdd.length,
    files: materialsToAdd.length,
    branches: outcomes,
  };
}

/** Find what the file and this project have in common, under any id it had so far. */
async function matchExisting(tx: AnyDB, target: ProjectRecordsTarget, records: ProjectRecords) {
  const { projectId, owner, sourceProjectId } = target;
  const ids = new LocalIds(projectId);
  ids.match('project', sourceProjectId, projectId);
  const named: Record<Exclude<IdKind, 'project'>, string[]> = {
    conversation: records.conversations.map((row) => row.conversationId),
    turn: records.turns.map((row) => row.turnHash),
    material: records.materials.map((row) => row.id),
    transition: records.proposals.map((row) => row.transitionId),
    workspace: [...new Set(records.proposals.map((row) => row.workspaceId))],
  };
  const earlier = new Map<string, string[]>();
  for (const { kind, id, earlierId } of records.earlierIds) {
    const key = JSON.stringify([kind, id]);
    earlier.set(key, [...(earlier.get(key) ?? []), earlierId]);
  }
  for (const [kind, all] of Object.entries(named) as [keyof typeof named, string[]][]) {
    const names = new Map(
      all.map((id) => [id, [id, ...(earlier.get(JSON.stringify([kind, id])) ?? [])]])
    );
    const imported = new Map(
      (
        await inParts([...new Set([...names.values()].flat())], (part) =>
          tx
            .select({ sourceId: projectImportIds.sourceId, localId: projectImportIds.localId })
            .from(projectImportIds)
            .where(
              and(
                eq(projectImportIds.projectId, projectId),
                eq(projectImportIds.kind, kind),
                inArray(projectImportIds.sourceId, part)
              )
            )
        )
      ).map(({ sourceId, localId }) => [sourceId, localId])
    );
    // Drafts here are open work. A file never adds to one, so only imported Workspaces match.
    const here =
      kind === 'workspace'
        ? new Set(imported.values())
        : await existing(tx, projectId, owner, kind, [
            ...new Set([...[...names.values()].flat(), ...imported.values()]),
          ]);
    for (const [id, known] of names) {
      const localIds = known.map((name) => imported.get(name) ?? name);
      const found = localIds.find((name) => here.has(name));
      if (found) ids.match(kind, id, found);
      else if (known.some((name) => imported.has(name))) ids.match(kind, id, null);
    }
  }
  return ids;
}

/** Which of these ids this project has, and for a conversation, whether it is the importer's. */
async function existing(
  tx: AnyDB,
  projectId: string,
  owner: ConversationReader,
  kind: 'conversation' | 'turn' | 'material' | 'transition',
  wanted: string[]
) {
  const rows = await inParts(wanted, (part): Promise<{ id: string }[]> => {
    if (kind === 'conversation')
      return tx
        .select({ id: conversations.conversationId })
        .from(conversations)
        .where(
          and(
            eq(conversations.projectId, projectId),
            ownConversations(owner),
            inArray(conversations.conversationId, part)
          )
        );
    if (kind === 'turn')
      return tx
        .select({ id: turns.turnHash })
        .from(turns)
        .innerJoin(conversations, eq(conversations.conversationId, turns.conversationId))
        .where(
          and(
            eq(turns.projectId, projectId),
            ownConversations(owner),
            inArray(turns.turnHash, part)
          )
        );
    if (kind === 'material')
      return tx
        .select({ id: materials.id })
        .from(materials)
        .where(and(eq(materials.projectId, projectId), inArray(materials.id, part)));
    return tx
      .select({ id: transitionProposalMemberships.transitionId })
      .from(transitionProposalMemberships)
      .where(
        and(
          eq(transitionProposalMemberships.projectId, projectId),
          inArray(transitionProposalMemberships.transitionId, part)
        )
      );
  });
  return new Set(rows.map(({ id }) => id));
}

/** A version finds its schema by content. The revision is only a number, and may be taken here. */
async function newSchemas(tx: AnyDB, projectId: string, incoming: SchemaEntry[]) {
  const rows = await tx
    .select({
      id: yschemaCompositionSnapshots.compositionId,
      revision: yschemaCompositionSnapshots.compositionRevision,
      hash: yschemaCompositionSnapshots.compositionHash,
    })
    .from(yschemaCompositionSnapshots)
    .where(eq(yschemaCompositionSnapshots.projectId, projectId));
  const hashes = new Set(rows.map(({ hash }) => hash));
  const taken = new Map<string, Set<number>>();
  const revisionsOf = (id: string) => {
    const known = taken.get(id) ?? new Set<number>();
    taken.set(id, known);
    return known;
  };
  for (const { id, revision } of rows) revisionsOf(id).add(revision);
  return incoming
    .filter(({ compositionHash }) => !hashes.has(compositionHash))
    .map((row) => {
      const revisions = revisionsOf(row.compositionId);
      let { compositionRevision } = row;
      if (revisions.has(compositionRevision)) compositionRevision = Math.max(...revisions) + 1;
      revisions.add(compositionRevision);
      return { ...row, compositionRevision };
    });
}

async function readParents(tx: AnyDB, projectId: string) {
  const rows = await tx
    .select({ digest: transitionCommits.digest, canonicalJson: transitionObjects.canonicalJson })
    .from(transitionCommits)
    .innerJoin(transitionObjects, eq(transitionObjects.digest, transitionCommits.digest))
    .where(eq(transitionCommits.projectId, projectId));
  return new Map(
    rows.map(({ digest, canonicalJson }) => [
      digest,
      (JSON.parse(canonicalJson).parents as { digest: string }[]).map((parent) => parent.digest),
    ])
  );
}

async function placeBranch(tx: AnyDB, projectId: string, name: string, head: string | null) {
  const now = new Date();
  await tx
    .insert(branches)
    .values({
      branchId: `br_${randomUUID().replaceAll('-', '')}`,
      projectId,
      name,
      headCommitHash: head,
      isCurrent: name === 'main' ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [branches.projectId, branches.name],
      set: { headCommitHash: head, updatedAt: now },
    });
}

/** Write rows that are all new here. Branches and version numbers are up to the caller. */
async function writeRecords(
  tx: AnyDB,
  { projectId, owner }: ProjectRecordsTarget,
  records: ProjectRecords,
  ids: LocalIds
): Promise<void> {
  const day = (value: string) => new Date(value);

  const createdBy = owner && `user:${owner.id}`;
  await inParts(records.conversations, async (part) => {
    await tx.insert(conversations).values(
      part.map((row) => ({
        projectId,
        conversationId: ids.add('conversation', row.conversationId, generateConversationId()),
        title: row.title,
        alias: row.alias,
        createdAt: day(row.createdAt),
        ownerPrincipalKind: owner?.kind ?? null,
        ownerPrincipalId: owner?.id ?? null,
      }))
    );
    return [];
  });
  await inParts(records.materials, async (part) => {
    await tx.insert(materials).values(
      part.map(({ addedByAgent, ...row }) => ({
        ...row,
        projectId,
        id: ids.add('material', row.id, generateMaterialId()),
        createdAt: day(row.createdAt as string),
        archivedAt: row.archivedAt ? day(row.archivedAt) : null,
        createdBy: addedByAgent ? 'agent:imported' : createdBy,
      }))
    );
    return [];
  });
  for (const { materialId, bytes } of records.materialFiles) {
    const file = Buffer.from(bytes);
    await tx.insert(materialFiles).values({
      materialId: ids.require('material', materialId),
      sha256: createHash('sha256').update(file).digest('hex'),
      byteLength: file.length,
      bytes: file,
    });
  }
  await inParts(records.turns, async (part) => {
    await tx.insert(turns).values(
      part.map((row) => {
        const createdAt = day(row.createdAt);
        const conversationId = ids.require('conversation', row.conversationId);
        const parentTurnHash = row.parentTurnHash ? ids.require('turn', row.parentTurnHash) : null;
        const contentBlocks = localized(
          row.contentBlocks ?? null,
          (id) => ids.find('material', id) ?? undefined
        );
        const turnHash = computeTurnHash({
          parent_turn_hash: parentTurnHash,
          project_id: projectId,
          conversation_id: conversationId,
          role: row.role,
          content: row.content,
          language: row.language ?? null,
          rings_json: row.ringsJson ?? null,
          created_at: createdAt.toISOString(),
          content_blocks: contentBlocks,
        });
        ids.add('turn', row.turnHash, turnHash);
        return {
          ...row,
          projectId,
          conversationId,
          parentTurnHash,
          contentBlocks,
          turnHash,
          createdAt,
        };
      })
    );
    return [];
  });

  const objects = records.graph.filter((record) => record.record === 'object');
  await inParts(objects, async (part) => {
    await tx
      .insert(transitionObjects)
      .values(
        part.map(({ descriptor, canonicalJson }) => ({
          digest: descriptor.digest,
          kind: descriptor.kind,
          schema: descriptor.schema,
          canonicalJson,
        }))
      )
      .onConflictDoNothing();
    return [];
  });
  await inParts(records.versions, async (part) => {
    await tx.insert(transitionCommits).values(
      part.map(({ digest, mediaType, recordedAt }) => ({
        projectId,
        digest,
        mediaType,
        createdAt: day(recordedAt),
      }))
    );
    return [];
  });
  await inParts(records.decisions, async (part) => {
    await tx.insert(transitionDecisionLedger).values(
      part.map(({ decidedBy, recordedAt, ...row }) => ({
        ...row,
        projectId,
        recordedAt: day(recordedAt as string),
        importedAs: decidedBy,
      }))
    );
    return [];
  });
  const workspaceId = (id: string) =>
    ids.find('workspace', id) ??
    ids.add('workspace', id, `imported:${randomUUID().replaceAll('-', '')}`);
  for (const { preparation, statements, receipts, ...row } of records.proposals) {
    const transitionId = ids.add(
      'transition',
      row.transitionId,
      `trn_${randomUUID().replaceAll('-', '')}`
    );
    await tx.insert(transitionProposalMemberships).values({
      ...row,
      transitionId,
      projectId,
      workspaceId: workspaceId(row.workspaceId),
      createdAt: day(row.createdAt as string),
    });
    if (preparation)
      await tx.insert(transitionProposalPreparations).values({ transitionId, ...preparation });
    if (statements.length)
      await tx.insert(transitionStatementMemberships).values(
        statements.map((statement) => ({
          ...statement,
          transitionId,
          createdAt: day(statement.createdAt as string),
        }))
      );
    if (receipts.length)
      await tx.insert(transitionCommandReceipts).values(
        receipts.map(({ actor, ...receipt }) => ({
          ...receipt,
          transitionId,
          projectId,
          actorId: importedActorId(actor),
          createdAt: day(receipt.createdAt as string),
        }))
      );
  }
  await inParts(records.changeSources, async (part) => {
    await tx
      .insert(changeSources)
      .values(
        part.map((row) => ({
          ...row,
          projectId,
          workspaceId: ids.require('workspace', row.workspaceId),
          materialId: row.materialId ? ids.get('material', row.materialId) : null,
          createdAt: day(row.createdAt as string),
          confirmedBy: row.confirmedBy ? importedActorId(row.confirmedBy) : null,
          confirmedAt: row.confirmedAt ? day(row.confirmedAt) : null,
        }))
      )
      .onConflictDoNothing();
    return [];
  });
  await inParts(records.draftMoves, async (part) => {
    await tx
      .insert(savedDraftMoves)
      .values(
        part.map((row) => ({
          ...row,
          projectId,
          workspaceId: ids.require('workspace', row.workspaceId),
        }))
      )
      .onConflictDoNothing();
    return [];
  });
  // The bytes stay as they are, also where they name an id of the first project.
  await inParts(records.requestNotes, async (part) => {
    await tx
      .insert(requestNotes)
      .values(
        part.map((row) => ({
          ...row,
          projectId,
          workspaceId: ids.require('workspace', row.workspaceId),
          removedBy: row.removedBy && importedActorId(row.removedBy),
          removedAt: row.removedAt ? day(row.removedAt) : null,
        }))
      )
      .onConflictDoNothing();
    return [];
  });
  if (records.schemas.length) {
    await tx.insert(yschemaCompositionSnapshots).values(
      records.schemas.map((row) => ({
        ...row,
        projectId,
        snapshotId: `imported_${randomUUID().replaceAll('-', '')}`,
        createdAt: day(row.createdAt as string),
      }))
    );
    await tx
      .insert(projectImportIds)
      .values(
        records.schemas.map(({ compositionHash: hash }) => ({
          projectId,
          kind: 'schema' as const,
          sourceId: hash,
          localId: hash,
        }))
      )
      .onConflictDoNothing();
  }
  if (records.presentations.length)
    await tx.insert(statePresentations).values(
      records.presentations.map((row) => ({
        ...row,
        projectId,
        createdBy: createdBy ?? 'human:local-user',
        createdAt: day(row.createdAt as string),
      }))
    );
}

/** Links to a version name its number, so every version keeps the number it had. */
async function keepVersionNumbers(tx: AnyDB, projectId: string, versions: VersionEntry[]) {
  if (!versions.length) return;
  await tx.execute(sql`
    DELETE FROM repository_object_addresses WHERE project_id = ${projectId} AND kind = 'commit'`);
  await inParts(versions, async (part) => {
    const rows = part.map(
      ({ digest, number }) => sql`(${projectId}, 'commit', ${digest}, ${number}::bigint)`
    );
    await tx.execute(sql`
      INSERT INTO repository_object_addresses (project_id, kind, object_id, number)
      VALUES ${sql.join(rows, sql`, `)}`);
    return [];
  });
  await tx.execute(sql`
    UPDATE repository_object_address_counters
    SET last_number = ${Math.max(...versions.map(({ number }) => number))}::bigint
    WHERE project_id = ${projectId} AND kind = 'commit'`);
}
