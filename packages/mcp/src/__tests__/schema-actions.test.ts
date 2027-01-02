import { beforeEach, expect, it, vi } from 'vitest';

const { previewStudioSchema, readStudioSchemaEditCandidate, saveStudioSchemaEditCandidate } =
  vi.hoisted(() => ({
    previewStudioSchema: vi.fn(),
    readStudioSchemaEditCandidate: vi.fn(),
    saveStudioSchemaEditCandidate: vi.fn(),
  }));
vi.mock('../backend.js', () => ({
  getApiClient: () => ({
    previewStudioSchema,
    readStudioSchemaEditCandidate,
    saveStudioSchemaEditCandidate,
  }),
}));

import { schemaCandidateHandler } from '../tools/schema-authoring.js';

const digest = (letter: string) => `sha256:${letter.repeat(64)}`;
const schema = (values: string[]) => ({
  yschema: '0.1',
  name: 'trip',
  nodes: { trip: { slots: { status: { type: 'string', enum: values } } } },
});
const add = (value: string) => ({ action: 'add_value', at: 'trip/status', rule: 'enum', value });
const call = (action: string, input: Record<string, unknown>) =>
  schemaCandidateHandler({ action, project_id: 'project-1', workspace_id: 'ws-1', input });
const text = async (result: ReturnType<typeof call>) => (await result).content[0]!.text;
const save = (input: Record<string, unknown>) =>
  call('save', {
    candidateIds: [],
    ifRevision: 0,
    retryKey: 'try-1',
    intent: 'Add a value',
    actions: [add('booked')],
    ...input,
  });

beforeEach(() => {
  vi.resetAllMocks();
  previewStudioSchema.mockImplementation(async (_project, input) =>
    input.schemaEditCandidate
      ? { schema: schema(['open', 'waiting']), schemaHash: digest('b') }
      : { schema: schema(['open']), schemaHash: digest('a') }
  );
  readStudioSchemaEditCandidate.mockResolvedValue({
    candidateId: 'candidate-1',
    revision: 2,
    retryKey: 'earlier',
    authoringDraft: { base: { schemaHash: digest('a') }, resultSchemaHash: digest('b') },
  });
  saveStudioSchemaEditCandidate.mockResolvedValue({ outcome: 'created' });
});

it('does the actions on the bound schema and saves the whole result', async () => {
  await save({});
  expect(readStudioSchemaEditCandidate).not.toHaveBeenCalled();
  const [, sent] = saveStudioSchemaEditCandidate.mock.lastCall!;
  expect(sent).toMatchObject({
    baseSchemaHash: digest('a'),
    localContribution: {},
    origin: 'api',
    schemaDefinition: schema(['open', 'booked']),
  });
  expect(sent).not.toHaveProperty('actions');
});

it('goes on from the saved candidate at the revision that was read', async () => {
  await save({ ifRevision: 2 });
  expect(saveStudioSchemaEditCandidate.mock.lastCall![1]).toMatchObject({
    baseSchemaHash: digest('a'),
    schemaDefinition: schema(['open', 'waiting', 'booked']),
  });
  await call('preview', {
    candidateIds: [],
    schemaEditCandidate: { candidateId: 'candidate-1', revision: 2 },
    actions: [add('booked')],
  });
  expect(previewStudioSchema.mock.lastCall![1]).toMatchObject({
    schemaDefinition: schema(['open', 'waiting', 'booked']),
  });
  expect(previewStudioSchema.mock.lastCall![1]).not.toHaveProperty('schemaEditCandidate');
});

it('says why it cannot, and saves nothing', async () => {
  expect(await text(save({ ifRevision: 1 }))).toContain('is at revision 2');
  expect(await text(save({ ifRevision: 1, retryKey: 'earlier' }))).toContain('already saved');
  expect(await text(save({ actions: [{ ...add('x'), at: 'trip/nothing' }] }))).toContain(
    'The schema has no trip/nothing.'
  );
  expect(await text(save({ actions: [null] }))).toContain('wrong form');
  expect(await text(save({ schemaDefinition: schema([]) }))).toContain('either actions');
  expect(saveStudioSchemaEditCandidate).not.toHaveBeenCalled();
});
