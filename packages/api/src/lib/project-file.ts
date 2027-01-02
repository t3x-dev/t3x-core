/** One project as one file: `name.t3x`, a zip that says what it holds and proves it is complete. */

import { createStatePresentation } from '@t3x-dev/application';
import { digestTransitionPreparationCanonicalJson } from '@t3x-dev/storage';
import {
  type ArchiveRepositoryRecord,
  createProjectArchiveManifest,
  describeProjectArchiveEntry,
  PROJECT_ARCHIVE_ENTRY_CONTRACT,
  type ProjectArchiveEntryKind,
  type ProjectArchiveManifest,
  type ProjectRecords,
  verifyArchiveRepositoryGraph,
  verifyProjectArchive,
} from '@t3x-dev/storage/backup';
import { strToU8, type Unzipped, unzip, type Zippable, zip } from 'fflate';
import { z } from 'zod';
import { MAX_LOGO_BYTES, pictureType } from './repository-profile';

export const PROJECT_FILE_MEDIA_TYPE = 'application/vnd.t3x.project+zip';
export const MAX_PROJECT_FILE_BYTES = 100 * 1024 * 1024;
/** What the file may hold once it is unpacked. */
const MAX_UNPACKED_BYTES = 400 * 1024 * 1024;
const MAX_RECORD_BYTES = 16 * 1024 * 1024;
/** Uploaded files are cut into records of this size. */
const FILE_PART_BYTES = 2 * 1024 * 1024;
const MANIFEST_PATH = 'manifest.json';

export class ProjectFileError extends Error {}

export interface ProjectFileAbout {
  name: string;
  description: string | null;
  readme: string;
  tags: string[];
  icon: { key: string; color: string } | null;
  logo: Uint8Array | null;
  /** The order people wrote names in. */
  fieldOrder: unknown[] | null;
  /** Conversations of other people that stayed behind. */
  conversationsLeftOut: number;
}

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const id = z.string().min(1).max(1000);
const instant = z.iso.datetime();
const optionalText = z.string().nullable().default(null);
const json = z.record(z.string(), z.unknown());
const actorKind = z.enum(['human', 'agent', 'service']);
const actorName = z.string().trim().min(1).max(200);

type Names = [name: string, inside?: Names][];
const fieldOrder: z.ZodType<Names> = z.lazy(() =>
  z.array(z.union([z.tuple([z.string()]), z.tuple([z.string(), fieldOrder])]))
);

const about = z.object({
  name: z.string().min(1),
  description: optionalText,
  readme: z.string(),
  tags: z.array(z.string()),
  icon: z.object({ key: z.string(), color: z.string() }).nullable(),
  logo: z.base64().nullable(),
  // Older files have none. An older T3X that reads this file leaves it out.
  fieldOrder: fieldOrder.nullable().default(null),
  conversationsLeftOut: z.int().min(0),
});

const conversation = z.object({
  conversationId: id,
  title: optionalText,
  alias: optionalText,
  createdAt: instant,
});
const turn = z.object({
  turnHash: digest,
  parentTurnHash: digest.nullable(),
  conversationId: id,
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: z.string(),
  language: optionalText,
  ringsJson: optionalText,
  contentBlocks: z.array(json).nullable(),
  createdAt: instant,
});
const material = z.object({
  id,
  sourceType: z.string().min(1),
  title: optionalText,
  filename: optionalText,
  mimeType: optionalText,
  contentText: z.string(),
  contentHash: z.string().min(1),
  metadata: json,
  tokenEstimate: z.int().min(0),
  createdAt: instant,
  archivedAt: instant.nullable().default(null),
  addedByAgent: z.boolean(),
});
const materialFilePart = z.object({ materialId: id, data: z.base64() });
const changeSource = z.object({
  workspaceId: id,
  actionId: id,
  quote: z.string(),
  url: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .default(null),
  materialId: id.nullable().default(null),
  page: z.int().positive().nullable().default(null),
  quoteCheck: z.enum(['found', 'unreadable']).nullable().default(null),
  textBefore: optionalText,
  textAfter: optionalText,
  createdAt: instant,
  confirmedBy: actorName.nullable(),
  confirmedAt: instant.nullable().default(null),
});

const names = z.array(z.string()).min(1);
const draftMove = z.object({
  workspaceId: id,
  actionId: id,
  moves: z.array(z.object({ from: names, to: names })).min(1),
});
const requestNote = z
  .object({
    workspaceId: id,
    actionId: id,
    digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
    note: z.string().min(1).nullable(),
    removedBy: actorName.nullable().default(null),
    removedAt: instant.nullable().default(null),
  })
  .refine(
    ({ note, removedBy, removedAt }) =>
      (note === null) === (removedAt !== null) && (removedAt === null) === (removedBy === null)
  );

const version = z.object({
  digest,
  mediaType: z.string().min(1),
  number: z.int().positive(),
  recordedAt: instant,
});
const decision = z.object({
  decisionDigest: digest,
  refName: z.string().min(1),
  policyUri: z.string().min(1),
  policyDigest: digest,
  actorKind,
  actorId: id,
  outcome: z.enum(['accepted', 'overridden']),
  observationScope: z.object({
    completeness: z.enum(['complete', 'partial']),
    sources: z.array(z.string().min(1)).min(1),
  }),
  statementIssuers: z.array(
    z.object({
      statement: z.object({
        kind: z.literal('statement'),
        schema: z.literal('t3x/statement/v1'),
        digest,
      }),
      actor: z.object({ kind: actorKind, id }),
    })
  ),
  recordedAt: instant,
  decidedBy: actorName,
});
const proposal = z.object({
  transitionId: id,
  workspaceId: id,
  workspaceRevision: z.int().positive(),
  refName: z.string().min(1),
  refHead: digest.nullable(),
  proposalDigest: digest,
  effectDigest: digest,
  requestKind: z.string().min(1),
  requestCanonicalJson: z.string(),
  requestDigest: digest,
  reducedRequestDigest: digest.nullish(),
  actorKind,
  actorId: id,
  requestId: id,
  createdAt: instant,
  preparation: z
    .object({ canonicalJson: z.string(), digest, reducedDigest: digest.nullish() })
    .nullable(),
  statements: z.array(
    z.object({
      statementDigest: digest,
      source: z.string().min(1),
      issuerKind: actorKind,
      issuerId: id,
      requestId: id,
      requestDigest: digest,
      createdAt: instant,
    })
  ),
  receipts: z.array(
    z.object({
      action: z.string().min(1),
      actorKind,
      actor: actorName,
      requestId: id,
      requestDigest: digest,
      resultKind: z.string().min(1),
      resultDigest: digest,
      createdAt: instant,
    })
  ),
});
const schema = z.object({
  compositionId: id,
  compositionRevision: z.int().positive(),
  compositionHash: z.string().min(1),
  compiledSchemaHash: z.string().min(1),
  compilerVersion: z.string().min(1),
  manifestJson: json,
  schemaJson: json,
  renderPlanJson: z.array(z.unknown()),
  originsJson: json,
  createdAt: instant,
});
const presentation = z.object({
  commitDigest: digest,
  presentationDigest: digest,
  document: json,
  revisionParentDigest: digest.nullable().default(null),
  createdAt: instant,
});
const pageDesign = z.object({ source: z.string().min(1) });
const earlierId = z.object({
  kind: z.enum(['project', 'conversation', 'turn', 'material', 'transition', 'workspace']),
  id,
  earlierId: id,
});

/** Which records each part of the file holds, beside the graph, which has a check of its own. */
const RECORDS = {
  source_evidence: {
    conversation,
    turn,
    material,
    material_file: materialFilePart,
    change_source: changeSource,
    draft_move: draftMove,
    request_note: requestNote,
    earlier_id: earlierId,
  },
  governance_evidence: { version, decision, proposal, schema },
  outputs: { presentation, page_design: pageDesign },
  workspace_state: {},
} as const;

const lines = (records: readonly unknown[]) =>
  strToU8(records.map((record) => `${JSON.stringify(record)}\n`).join(''));
const named = (record: string, rows: readonly object[]) => rows.map((row) => ({ record, ...row }));

/** Pack a project. The result is checked in the same way as an import checks it. */
export async function writeProjectFile(input: {
  projectId: string;
  coreSchemaVersion: number;
  about: ProjectFileAbout;
  records: ProjectRecords;
}): Promise<Uint8Array> {
  const { records } = input;
  const files = records.materialFiles.flatMap(({ materialId, bytes }) =>
    Array.from({ length: Math.max(1, Math.ceil(bytes.length / FILE_PART_BYTES)) }, (_, part) => ({
      materialId,
      data: Buffer.from(
        bytes.subarray(part * FILE_PART_BYTES, (part + 1) * FILE_PART_BYTES)
      ).toString('base64'),
    }))
  );
  const rows: Record<Exclude<ProjectArchiveEntryKind, 'project_metadata'>, object[]> = {
    source_evidence: [
      ...named('conversation', records.conversations),
      ...named('turn', records.turns),
      ...named('material', records.materials),
      ...named('material_file', files),
      ...named('change_source', records.changeSources),
      ...named('draft_move', records.draftMoves),
      ...named('request_note', records.requestNotes),
      ...named('earlier_id', records.earlierIds),
    ],
    repository_graph: records.graph,
    governance_evidence: [
      ...named('version', records.versions),
      ...named('decision', records.decisions),
      ...named('proposal', records.proposals),
      ...named('schema', records.schemas),
    ],
    workspace_state: [],
    outputs: [
      ...named('presentation', records.presentations),
      ...named('page_design', records.pageDesign ? [{ source: records.pageDesign }] : []),
    ],
  };
  const { logo } = input.about;
  const metadata = strToU8(
    JSON.stringify({ ...input.about, logo: logo && Buffer.from(logo).toString('base64') })
  );
  const parts: Zippable = {
    [PROJECT_ARCHIVE_ENTRY_CONTRACT.project_metadata.path]: metadata,
  };
  const entries = [describeProjectArchiveEntry('project_metadata', metadata, 1)];
  for (const [kind, held] of Object.entries(rows) as [ProjectArchiveEntryKind, object[]][]) {
    const bytes = lines(held);
    parts[PROJECT_ARCHIVE_ENTRY_CONTRACT[kind].path] = bytes;
    entries.push(describeProjectArchiveEntry(kind, bytes, held.length));
  }
  parts[MANIFEST_PATH] = strToU8(
    JSON.stringify(
      createProjectArchiveManifest({
        source: {
          projectId: input.projectId,
          projectName: input.about.name,
          coreSchemaVersion: input.coreSchemaVersion,
          commitModel: 'CommitV2',
        },
        entries,
      })
    )
  );
  const file = await new Promise<Uint8Array>((resolve, reject) =>
    zip(parts, { level: 6 }, (error, data) => (error ? reject(error) : resolve(data)))
  );
  if (file.length > MAX_PROJECT_FILE_BYTES)
    throw new ProjectFileError('This project is too large for one file. The limit is 100 MB.');
  // Never hand out a file that could not be imported again.
  await readProjectFile(file).catch(() => {
    throw new ProjectFileError(
      'This project could not be packed. Its history is larger than one file can hold, or a part of it is missing.'
    );
  });
  return file;
}

const PATHS = new Set<string>([
  MANIFEST_PATH,
  ...Object.values(PROJECT_ARCHIVE_ENTRY_CONTRACT).map(({ path }) => path),
]);

async function unpack(file: Uint8Array): Promise<Unzipped> {
  const seen = new Set<string>();
  let total = 0;
  let problem: string | null = null;
  try {
    const parts = await new Promise<Unzipped>((resolve, reject) =>
      unzip(
        file,
        {
          filter: ({ name, originalSize }) => {
            total += originalSize;
            if (!PATHS.has(name) || seen.has(name)) problem = 'This is not a T3X project file.';
            else if (total > MAX_UNPACKED_BYTES) problem = 'This file is too large to import.';
            seen.add(name);
            return !problem;
          },
        },
        (error, data) => (error ? reject(error) : resolve(data))
      )
    );
    if (!problem && seen.size !== PATHS.size) problem = 'This is not a T3X project file.';
    if (!problem) return parts;
  } catch {
    problem ??= 'This is not a T3X project file, or it is damaged.';
  }
  throw new ProjectFileError(problem);
}

function* parsedLines(bytes: Uint8Array): Generator<unknown> {
  const decoder = new TextDecoder();
  for (let start = 0; start < bytes.length; ) {
    const end = bytes.indexOf(10, start);
    const stop = end < 0 ? bytes.length : end;
    yield JSON.parse(decoder.decode(bytes.subarray(start, stop)));
    start = stop + 1;
  }
}

/** Read a file from anywhere. It is only returned when every part is present and fits together. */
export async function readProjectFile(file: Uint8Array): Promise<{
  manifest: ProjectArchiveManifest;
  about: ProjectFileAbout;
  records: ProjectRecords;
}> {
  const parts = await unpack(file);
  const damaged = new ProjectFileError('This file is damaged, or someone changed it.');
  let claimed: unknown;
  try {
    claimed = JSON.parse(new TextDecoder().decode(parts[MANIFEST_PATH]));
  } catch {
    throw damaged;
  }
  if ((claimed as { version?: unknown } | null)?.version !== 1)
    throw new ProjectFileError('This file was made by a newer T3X. Update this one first.');
  const { valid, manifest } = await verifyProjectArchive(claimed, (path) => [parts[path]!], {
    maxEntryBytes: MAX_UNPACKED_BYTES,
    maxTotalBytes: MAX_UNPACKED_BYTES,
    maxRecordBytes: MAX_RECORD_BYTES,
  });
  if (!valid || !manifest) throw damaged;
  try {
    const part = (kind: ProjectArchiveEntryKind) =>
      parts[PROJECT_ARCHIVE_ENTRY_CONTRACT[kind].path]!;
    const graph = [...parsedLines(part('repository_graph'))] as ArchiveRepositoryRecord[];
    await verifyArchiveRepositoryGraph(graph);
    const read = <T extends z.ZodType>(
      kind: keyof typeof RECORDS,
      record: string,
      type: T
    ): z.output<T>[] =>
      [...parsedLines(part(kind))].flatMap((value) =>
        (value as { record?: unknown }).record === record ? [type.parse(value)] : []
      );
    for (const [kind, types] of Object.entries(RECORDS))
      for (const value of parsedLines(part(kind as ProjectArchiveEntryKind)))
        if (!Object.hasOwn(types, String((value as { record?: unknown }).record))) throw damaged;

    const described = about.parse([...parsedLines(part('project_metadata'))][0]);
    const logo = described.logo ? Buffer.from(described.logo, 'base64') : null;
    if (logo && (logo.length > MAX_LOGO_BYTES || !pictureType(logo))) throw damaged;
    const materialFiles = new Map<string, Buffer[]>();
    for (const { materialId, data } of read('source_evidence', 'material_file', materialFilePart))
      materialFiles.set(materialId, [
        ...(materialFiles.get(materialId) ?? []),
        Buffer.from(data, 'base64'),
      ]);
    const designs = read('outputs', 'page_design', pageDesign);
    const records = {
      graph,
      conversations: read('source_evidence', 'conversation', conversation),
      turns: read('source_evidence', 'turn', turn),
      materials: read('source_evidence', 'material', material),
      materialFiles: [...materialFiles].map(([materialId, bytes]) => ({
        materialId,
        bytes: Buffer.concat(bytes),
      })),
      changeSources: read('source_evidence', 'change_source', changeSource),
      draftMoves: read('source_evidence', 'draft_move', draftMove),
      requestNotes: read('source_evidence', 'request_note', requestNote),
      earlierIds: read('source_evidence', 'earlier_id', earlierId),
      versions: read('governance_evidence', 'version', version),
      decisions: read('governance_evidence', 'decision', decision),
      proposals: read('governance_evidence', 'proposal', proposal),
      schemas: read('governance_evidence', 'schema', schema),
      presentations: read('outputs', 'presentation', presentation),
      pageDesign: designs[0]?.source ?? null,
    } as ProjectRecords;
    if (designs.length > 1 || !holdsTogether(records)) throw damaged;
    return { manifest, about: { ...described, logo }, records };
  } catch {
    // The reason can quote private text from the file.
    throw damaged;
  }
}

/** Every version and object that a record names has to be in this same file. */
function holdsTogether({ graph, versions, decisions, proposals, presentations }: ProjectRecords) {
  const objects = new Set<string>();
  const commits = new Set<string>();
  for (const record of graph) {
    if (record.record === 'object') objects.add(record.descriptor.digest);
    if (record.record === 'commit') commits.add(record.digest);
  }
  const unique = (values: unknown[]) => new Set(values).size === values.length;
  return (
    versions.length === commits.size &&
    unique(versions.map(({ digest }) => digest)) &&
    unique(versions.map(({ number }) => number)) &&
    versions.every(({ digest }) => commits.has(digest)) &&
    decisions.every(({ decisionDigest }) => objects.has(decisionDigest)) &&
    proposals.every(
      ({ proposalDigest, effectDigest, preparation, statements, receipts }) =>
        objects.has(proposalDigest) &&
        objects.has(effectDigest) &&
        statements.every(({ statementDigest }) => objects.has(statementDigest)) &&
        receipts.every(({ resultDigest }) => objects.has(resultDigest)) &&
        (!preparation ||
          digestTransitionPreparationCanonicalJson(preparation.canonicalJson) ===
            (preparation.reducedDigest ?? preparation.digest))
    ) &&
    presentations.every(
      ({ commitDigest, presentationDigest, document }) =>
        commits.has(commitDigest) &&
        createStatePresentation(document as never).digest === presentationDigest
    )
  );
}
