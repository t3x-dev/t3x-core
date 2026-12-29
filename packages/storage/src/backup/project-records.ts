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
  transitionDecisionAuthorizations,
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
export interface VersionEntry {
  digest: string;
  mediaType: string;
  number: number;
  recordedAt: string;
}
export type DecisionEntry = Travelling<Insert<typeof transitionDecisionLedger>, 'importedAs'> & {
  /** The name of the person, or of the kind of app, that decided. */
  decidedBy: string;
  authorized: boolean;
};
export type ProposalEntry = Travelling<Insert<typeof transitionProposalMemberships>> & {
  preparation: { canonicalJson: string; digest: string } | null;
  statements: Travelling<Insert<typeof transitionStatementMemberships>, 'transitionId'>[];
  receipts: (Travelling<Insert<typeof transitionCommandReceipts>, 'transitionId' | 'actorId'> & {
    actor: string;
  })[];
};
export type SchemaEntry = Travelling<Insert<typeof yschemaCompositionSnapshots>, 'snapshotId'>;
export type PresentationEntry = Travelling<Insert<typeof statePresentations>, 'createdBy'>;

export interface ProjectRecords {
  conversations: ConversationEntry[];
  turns: TurnEntry[];
  materials: MaterialEntry[];
  materialFiles: MaterialFileEntry[];
  changeSources: ChangeSourceEntry[];
  graph: ArchiveRepositoryRecord[];
  versions: VersionEntry[];
  decisions: DecisionEntry[];
  proposals: ProposalEntry[];
  schemas: SchemaEntry[];
  presentations: PresentationEntry[];
  pageDesign: string | null;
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
  const [decisionRows, authorized] = await Promise.all([
    inParts(decisionDigests, (part) =>
      db
        .select()
        .from(transitionDecisionLedger)
        .where(
          and(
            eq(transitionDecisionLedger.projectId, projectId),
            inArray(transitionDecisionLedger.decisionDigest, part)
          )
        )
    ),
    inParts(decisionDigests, (part) =>
      db
        .select({ digest: transitionDecisionAuthorizations.decisionDigest })
        .from(transitionDecisionAuthorizations)
        .where(
          and(
            eq(transitionDecisionAuthorizations.projectId, projectId),
            inArray(transitionDecisionAuthorizations.decisionDigest, part)
          )
        )
    ).then((rows) => new Set(rows.map(({ digest }) => digest))),
  ]);

  const workspaces = new Set(proposalRows.map(({ row }) => row.workspaceId));
  const sourceRows = await inParts([...workspaces], (part) =>
    db
      .select()
      .from(changeSources)
      .where(and(eq(changeSources.projectId, projectId), inArray(changeSources.workspaceId, part)))
  );
  const committedActions = new Set(
    proposalRows.flatMap(({ row, preparation }) => {
      const saved = preparation && JSON.parse(preparation.canonicalJson);
      const actions: { actionId: string }[] = saved?.ledger?.actions ?? [];
      return actions.map(({ actionId }) => JSON.stringify([row.workspaceId, actionId]));
    })
  );
  const keptSources = sourceRows.filter((row) =>
    committedActions.has(JSON.stringify([row.workspaceId, row.actionId]))
  );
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
  ]);
  const saved = new Set(commits);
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
      authorized: authorized.has(row.decisionDigest),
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

/**
 * Write the records into a project that was just created, in the same transaction.
 *
 * Conversations, sources and proposals get new ids, so a file never points at anything that this
 * T3X already holds. Versions keep their identity, because it is computed from their content.
 */
export async function insertProjectRecords(
  tx: AnyDB,
  target: { projectId: string; owner: ConversationReader; sourceProjectId: string },
  records: ProjectRecords
): Promise<void> {
  const { projectId, owner } = target;
  const ids: Insert<typeof projectImportIds>[] = [];
  const known = new Map<string, string>();
  type Kind = Insert<typeof projectImportIds>['kind'];
  const add = (kind: Kind, sourceId: string, localId: string) => {
    const key = JSON.stringify([kind, sourceId]);
    if (known.has(key)) throw new ProjectRecordsError(`The file holds the same ${kind} twice.`);
    known.set(key, localId);
    ids.push({ projectId, kind, sourceId, localId });
    return localId;
  };
  const local = (kind: Kind, sourceId: string) => {
    const found = known.get(JSON.stringify([kind, sourceId]));
    if (!found) throw new ProjectRecordsError(`The file names a ${kind} that it does not hold.`);
    return found;
  };
  const day = (value: string) => new Date(value);
  add('project', target.sourceProjectId, projectId);

  const createdBy = owner && `user:${owner.id}`;
  await inParts(records.conversations, async (part) => {
    await tx.insert(conversations).values(
      part.map((row) => ({
        projectId,
        conversationId: add('conversation', row.conversationId, generateConversationId()),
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
        id: add('material', row.id, generateMaterialId()),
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
      materialId: local('material', materialId),
      sha256: createHash('sha256').update(file).digest('hex'),
      byteLength: file.length,
      bytes: file,
    });
  }
  await inParts(records.turns, async (part) => {
    await tx.insert(turns).values(
      part.map((row) => {
        const createdAt = day(row.createdAt);
        const conversationId = local('conversation', row.conversationId);
        const parentTurnHash = row.parentTurnHash ? local('turn', row.parentTurnHash) : null;
        const contentBlocks = localized(row.contentBlocks ?? null, (id) =>
          known.get(JSON.stringify(['material', id]))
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
        add('turn', row.turnHash, turnHash);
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
  await keepVersionNumbers(tx, projectId, records.versions);
  for (const record of records.graph) {
    if (record.record !== 'ref') continue;
    const now = new Date();
    await tx
      .insert(branches)
      .values({
        branchId: `br_${randomUUID().replaceAll('-', '')}`,
        projectId,
        name: record.name,
        headCommitHash: record.head,
        isCurrent: record.name === 'main' ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [branches.projectId, branches.name],
        set: { headCommitHash: record.head, updatedAt: now },
      });
  }

  await inParts(records.decisions, async (part) => {
    const rows = part.map(({ decidedBy, authorized, recordedAt, ...row }) => ({
      row: { ...row, projectId },
      recordedAt: day(recordedAt as string),
      authorized,
      importedAs: decidedBy,
    }));
    await tx
      .insert(transitionDecisionLedger)
      .values(rows.map(({ row, recordedAt, importedAs }) => ({ ...row, recordedAt, importedAs })));
    const authorizedRows = rows.filter(({ authorized }) => authorized);
    if (authorizedRows.length)
      await tx
        .insert(transitionDecisionAuthorizations)
        .values(
          authorizedRows.map(({ row, recordedAt }) => ({ ...row, authorizedAt: recordedAt }))
        );
    return [];
  });
  const workspaceId = (id: string) =>
    known.get(JSON.stringify(['workspace', id])) ??
    add('workspace', id, `imported:${randomUUID().replaceAll('-', '')}`);
  for (const { preparation, statements, receipts, ...row } of records.proposals) {
    const transitionId = add(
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
    await tx.insert(changeSources).values(
      part.map((row) => ({
        ...row,
        projectId,
        workspaceId: local('workspace', row.workspaceId),
        materialId: row.materialId ? local('material', row.materialId) : null,
        createdAt: day(row.createdAt as string),
        confirmedBy: row.confirmedBy ? importedActorId(row.confirmedBy) : null,
        confirmedAt: row.confirmedAt ? day(row.confirmedAt) : null,
      }))
    );
    return [];
  });
  if (records.schemas.length)
    await tx.insert(yschemaCompositionSnapshots).values(
      records.schemas.map((row) => ({
        ...row,
        projectId,
        snapshotId: `imported_${randomUUID().replaceAll('-', '')}`,
        createdAt: day(row.createdAt as string),
      }))
    );
  if (records.presentations.length)
    await tx.insert(statePresentations).values(
      records.presentations.map((row) => ({
        ...row,
        projectId,
        createdBy: createdBy ?? 'human:local-user',
        createdAt: day(row.createdAt as string),
      }))
    );
  // A design came from outside, so a person here approves it before it is used.
  if (records.pageDesign !== null)
    await proposePageDesign(tx, {
      projectId,
      digest: `sha256:${createHash('sha256').update(records.pageDesign, 'utf8').digest('hex')}`,
      source: records.pageDesign,
      createdBy: createdBy ?? 'human:local-user',
    });
  await inParts(ids, async (part) => {
    await tx.insert(projectImportIds).values(part);
    return [];
  });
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
