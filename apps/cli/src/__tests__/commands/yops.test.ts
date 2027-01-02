import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockClient = {
  proposeTransition: vi.fn(),
  sourceThreads: { legacyYOpsEvidence: vi.fn() },
};
vi.mock('@t3x-dev/api-client', () => ({ createClient: vi.fn(() => mockClient) }));
const mockSpinner = { start: vi.fn(), stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
vi.mock('ora', () => ({ default: vi.fn(() => mockSpinner) }));
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});

vi.mock('node:fs', () => ({
  readFileSync: vi.fn((path: string) => {
    if (String(path).endsWith('.yaml')) {
      return 'yops:\n  - set: /trip/budget\n    to: 5000\n';
    }
    throw new Error(`unexpected path: ${path}`);
  }),
}));

import { Command } from 'commander';
import { registerYopsCommands } from '../../commands/yops.js';

function createProgram() {
  const program = new Command();
  program.exitOverride();
  registerYopsCommands(program);
  return program;
}

describe('yops apply', () => {
  beforeEach(() => vi.clearAllMocks());

  it('proposes file YOps through Transition authority', async () => {
    mockClient.proposeTransition.mockResolvedValue({ transition_id: 'trn_1' });

    await createProgram().parseAsync([
      'node',
      'test',
      'yops',
      'apply',
      'workspace_1',
      '-p',
      'proj_1',
      '--request-id',
      'req_1',
      '--file',
      'ops.yaml',
      '--if-revision',
      '7',
      '--why',
      'Refine budget',
    ]);

    expect(mockClient.proposeTransition).toHaveBeenCalledWith('proj_1', {
      kind: 'structured_yops',
      request_id: 'req_1',
      workspace_id: 'workspace_1',
      operations: [{ set: '/trip/budget', to: 5000 }],
      if_revision: 7,
      why: 'Refine budget',
    });
  });

  it('does not call the legacy Draft apply method', async () => {
    mockClient.proposeTransition.mockResolvedValue({ transition_id: 'trn_1' });

    await createProgram().parseAsync([
      'node',
      'test',
      'yops',
      'apply',
      'workspace_1',
      '-p',
      'proj_1',
      '--request-id',
      'req_1',
      '--file',
      'ops.yaml',
    ]);

    expect(mockClient.proposeTransition).toHaveBeenCalledOnce();
    expect('applyYOps' in mockClient).toBe(false);
  });
});

describe('yops log', () => {
  beforeEach(() => vi.clearAllMocks());

  it('names the word and the place, also for entries from before the five words', async () => {
    const source = { type: 'human', author: 'Ana' };
    mockClient.sourceThreads.legacyYOpsEvidence.mockResolvedValue({
      items: [
        {
          source: 'manual',
          created_at: '2027-01-01',
          lifecycle: { status: 'archived' },
          // The database returns the fields of an edit in its own order.
          yops: [
            { in: '/trip', add: 5000, name: 'budget', source },
            { to: 'Osaka', set: '/trip/city', source },
            { source, define: { path: 'trip' } },
          ],
        },
      ],
    });
    await createProgram().parseAsync([
      'node',
      'test',
      'yops',
      'log',
      '-p',
      'proj_1',
      '-c',
      'conv_1',
    ]);
    const lines = vi.mocked(console.log).mock.calls.map(([line]) => line);
    expect(lines.slice(1)).toEqual(['  add: /trip/budget', '  set: /trip/city', '  define: trip']);
  });

  it('reads project-scoped archived evidence instead of the retired route', async () => {
    mockClient.sourceThreads.legacyYOpsEvidence.mockResolvedValue({
      mode: 'historical_evidence',
      authoritative_for_project_state: false,
      items: [],
      page: { total: 0, limit: 100, offset: 0 },
    });

    await createProgram().parseAsync([
      'node',
      'test',
      'yops',
      'log',
      '--project',
      'proj_1',
      '--conversation',
      'conv_1',
    ]);

    expect(mockClient.sourceThreads.legacyYOpsEvidence).toHaveBeenCalledWith('proj_1', 'conv_1', {
      order: 'asc',
      archivedOnly: true,
    });
  });
});
