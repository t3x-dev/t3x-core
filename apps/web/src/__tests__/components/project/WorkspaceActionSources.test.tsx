// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StorySource, type ValueStoryFacts } from '@/components/changes/ValueStory';
import { ActionSources } from '@/components/workspace-shell/live/ActionSources';
import { actionSources, excerptOffset, writtenPlaces } from '@/domain/workspaces/actionSources';

const read = vi.hoisted(() => vi.fn());
const locate = vi.hoisted(() => vi.fn());
const list = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/shared/useApi', () => ({ useTurn: read }));
vi.mock('@/infrastructure/materials', () => ({
  locateMaterialQuote: locate,
  listMaterialsByProject: list,
}));
afterEach(() => {
  cleanup();
  read.mockReset();
  locate.mockReset();
});
const hash = 'sha256:' + 'a'.repeat(64);
const resource = { uri: 't3x://projects/p/conversations/chat/turns/' + encodeURIComponent(hash) };
const quote = '检查投影设备';
const reason = 'The room was already cleaned.';
const evidence = {
  resource,
  locator: { scheme: 't3x.text-quote/v1', value: { quote, occurrence: 1 } },
};
function action(preparation: unknown): WorkspaceAuthoringAction {
  return {
    actionId: 'recorded',
    sequence: 1,
    actor: { id: 'assistant', kind: 'agent' },
    publishedAt: '2026-12-21',
    channel: 'assistant',
    operations: [],
    beforeRevision: 1,
    afterRevision: 2,
    generation: { preparation, preparationDigest: 'source', transitionId: 't' },
  };
}
const data = action({
  context: { sources: [resource] },
  bindings: [
    {
      paths: ['candidate/instructions/summary'],
      reason,
      evidence: [evidence],
      assumptions: ['Current week'],
    },
  ],
});
it('separates evidence from reasoning and locates the recorded occurrence on demand', async () => {
  const content = quote + '。已打扫会议室。请' + quote + '。';
  read.mockReturnValue({
    data: { project_id: 'p', role: 'user', conversation_id: 'chat', turn_hash: hash, content },
  });
  const { container } = render(<ActionSources action={data} projectId="p" />);
  fireEvent.click(screen.getByText('Sources'));
  expect(screen.getByText(quote)).toBeVisible();
  expect(screen.getByText(reason)).toBeVisible();
  expect(screen.getByText('Current week')).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Original message'));
  await screen.findByText(/已打扫会议室/);
  expect(read).toHaveBeenCalledWith(hash);
  expect(container.querySelector('details details mark')?.previousSibling?.textContent).toBe(
    quote + '。已打扫会议室。请'
  );
  expect(excerptOffset('only once ' + quote, { name: 'chat', quote, occurrence: 1 })).toBe(-1);
});
it('keeps the quoted words when the conversation belongs to someone else', async () => {
  read.mockReturnValue({ error: Object.assign(new Error('Not found'), { code: 'NOT_FOUND' }) });
  render(<ActionSources action={data} projectId="p" expanded />);
  fireEvent.click(screen.getByText('Original message'));
  expect(screen.getByText(quote)).toBeVisible();
  expect(
    await screen.findByText(/Only the person who started this conversation can open it/)
  ).toBeVisible();
  expect(screen.queryByText('Retry lookup')).toBeNull();
});
it('never exposes another conversation or interprets a related turn as a citation', async () => {
  read.mockReturnValue({
    data: {
      project_id: 'p',
      role: 'user',
      conversation_id: 'other',
      turn_hash: hash,
      content: 'secret',
    },
  });
  const entry = action({
    context: { sources: [resource] },
    bindings: [{ paths: ['field'], reason }],
  });
  render(<ActionSources action={entry} projectId="p" />);
  fireEvent.click(screen.getByText('Sources'));
  expect(screen.getByText('Conversation in T3X')).toBeVisible();
  expect(screen.queryByRole('blockquote')).toBeNull();
  fireEvent.click(screen.getByText('Original message'));
  await screen.findByRole('alert');
  expect(screen.queryByText('secret')).toBeNull();
  expect(actionSources('another', data).bindings[0].evidence).toEqual([]);
  const bad = action({
    context: {
      sources: [
        { uri: 'https://example.com' },
        { uri: resource.uri + '/other' },
        { uri: resource.uri.replace(/turns.*/, 'turns/%2e%2e%2f') },
      ],
    },
    bindings: [null, {}],
  });
  expect(actionSources('p', bad)).toEqual({ bindings: [], related: [] });
});

it('shows beside one value only the words that led to it', async () => {
  locate.mockResolvedValue({ material_id: 'mat_1', name: 'terms.pdf', found: true, pages: [3] });
  const binding = (path: string, words: string) => ({
    paths: [path],
    reason: 'About ' + path,
    evidence: [
      {
        resource: { uri: 't3x://projects/p/materials/mat_1' },
        locator: { scheme: 't3x.text-quote/v1', value: { quote: words } },
      },
    ],
  });
  const both = action({
    bindings: [binding('dinner', 'Dinner at seven'), binding('budget', 'At most 3900')],
  });
  render(<StorySource projectId="p" story={{ action: both, path: 'budget' } as ValueStoryFacts} />);
  expect(await screen.findByText(/At most 3900/)).toBeVisible();
  expect(screen.queryByText(/Dinner at seven/)).toBeNull();
});

it('shows a quote from a PDF in the same box, with its page and the text around it', async () => {
  locate.mockResolvedValue({
    material_id: 'mat_1',
    name: 'terms.pdf',
    has_file: true,
    found: true,
    pages: [12],
    before: 'Clause 9.',
  });
  const cited = action({
    bindings: [
      {
        paths: ['period'],
        reason: 'The contract allows 45 days.',
        evidence: [
          {
            resource: { uri: 't3x://projects/p/materials/mat_1' },
            locator: { scheme: 't3x.text-quote/v1', value: { quote: 'within 45 days' } },
          },
        ],
      },
    ],
  });
  render(<ActionSources action={cited} projectId="p" />);
  expect(locate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Sources'));
  expect(await screen.findByText('terms.pdf, page 12')).toBeVisible();
  expect(locate).toHaveBeenCalledWith('p', 'mat_1', 'within 45 days');
  expect(screen.getByRole('link', { name: 'Open page 12' })).toHaveAttribute(
    'href',
    '/api/v1/projects/p/materials/mat_1/file#page=12'
  );
  expect(screen.getByText('The contract allows 45 days.')).toBeVisible();
});

it('names the file the AI read and opens it when no exact words were recorded', async () => {
  list.mockResolvedValue([
    { id: 'mat_1', source_type: 'document', filename: 'interview.pdf', title: 'Interview' },
  ]);
  const uncited = action({
    context: { sources: [{ uri: 't3x://projects/p/materials/mat_1' }] },
    bindings: [{ paths: ['content', 'content/trees'], reason: 'The notes name graduates.' }],
  });
  render(<ActionSources action={uncited} projectId="p" expanded />);
  expect(await screen.findByText('interview.pdf')).toBeVisible();
  expect(screen.getByText('No exact words recorded.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open file' })).toHaveAttribute(
    'href',
    '/api/v1/projects/p/materials/mat_1/file'
  );
  expect(screen.getByText('The notes name graduates.')).toBeVisible();
  expect(screen.queryByText(/content|mat_1/)).toBeNull();
});

it('names the values a change writes and not the parts that hold them', () => {
  const tree = 'content/trees/[key=candidate]';
  expect(
    writtenPlaces([
      'domain',
      'version',
      'content',
      'content/trees',
      tree,
      `${tree}/children/[key=summary]`,
      `${tree}/children/[key=summary]/slots/audience`,
    ])
  ).toBe('summary › audience');
  expect(writtenPlaces(['a/b', 'a/c', 'a/d', 'a/e'])).toBe('a › b, a › c, a › d, 1 more');
});
it('opens the page that the AI read when the same words are on several pages', async () => {
  locate.mockResolvedValue({
    material_id: 'm1',
    name: 'handbook.pdf',
    has_file: true,
    found: true,
    pages: [3, 37],
  });
  const page = { uri: 't3x://projects/p/materials/m1/pages/37' };
  const locator = { scheme: 't3x.text-quote/v1', value: { quote: 'timeout is 75' } };
  render(
    <ActionSources
      action={action({
        context: { sources: [page] },
        bindings: [{ paths: ['a/b'], reason, evidence: [{ resource: page, locator }] }],
      })}
      projectId="p"
      expanded
    />
  );
  expect(await screen.findByRole('link', { name: /Open page 37/ })).toHaveAttribute(
    'href',
    '/api/v1/projects/p/materials/m1/file#page=37'
  );
  expect(screen.queryByText('The AI also read')).toBeNull();
});

it('shows only the sources of one value, and all of them when none is recorded for it', () => {
  const walk = 'content/trees/[key=care]/children/[key=walk]/slots/';
  const two = action({
    bindings: [
      { paths: ['content', `${walk}note`], reason: 'Length of a walk', evidence: [evidence] },
      { paths: ['content', `${walk}time`], reason: 'Time of a walk', evidence: [] },
    ],
  });
  const reasons = (place?: string) =>
    actionSources('p', two, place).bindings.map((binding) => binding.reason);
  expect(reasons(`${walk}note`)).toEqual(['Length of a walk']);
  expect(reasons('content/trees/[key=care]/children/[key=walk]')).toHaveLength(2);
  expect(reasons(`${walk}other`)).toHaveLength(2);
  expect(reasons()).toHaveLength(2);
});
