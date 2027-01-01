// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { PAGE_DESIGN_PROMPT } from '@t3x-dev/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateShareButton } from '@/components/project/StateShareButton';
import { ApiError } from '@/infrastructure/core';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  download: vi.fn(),
  copy: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
  designs: vi.fn(),
  approve: vi.fn(),
  generate: vi.fn(),
  plan: vi.fn(),
  upgrade: vi.fn(),
  models: vi.fn(),
  remove: vi.fn(),
  search: vi.fn(),
  choices: vi.fn(),
  apps: vi.fn(),
}));
vi.mock('@/infrastructure/stateExport', () => ({
  fetchStateExport: mocks.fetch,
  downloadStateExport: mocks.download,
}));
vi.mock('@/hooks/shared/useClipboard', () => ({ useClipboard: () => ({ copy: mocks.copy }) }));

vi.mock('@/infrastructure/pageDesigns', () => ({
  fetchPageDesigns: mocks.designs,
  approvePageDesign: mocks.approve,
  generatePageDesign: mocks.generate,
  removePageDesign: mocks.remove,
}));
vi.mock('@/components/settings/accountPlan', () => ({
  useAccountPlan: mocks.plan,
  useUpgradeAction: mocks.upgrade,
}));
vi.mock('@/hooks/shared/useAvailableModels', () => ({ useAvailableModels: mocks.models }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mocks.search()) }));

vi.mock('@/infrastructure/mcpDelegations', () => ({
  readConnectionChoices: mocks.choices,
  readConnectedApps: mocks.apps,
  disconnectApp: vi.fn(),
}));
vi.mock('@/infrastructure/misc', () => ({
  listShareLinks: mocks.list,
  createShareLink: mocks.create,
  revokeShareLink: mocks.revoke,
}));

const digest = `sha256:${'a'.repeat(64)}`;
function open(canCreateLink = false) {
  render(
    <StateShareButton
      projectId="p"
      projectName="Kyoto trip"
      commitDigest={digest}
      canCreateLink={canCreateLink}
    />
  );
  expect(mocks.fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.fetch.mockImplementation(async (_project, _digest, format, scope) => ({
    format,
    scope,
    content: `${format} file`,
  }));
  mocks.copy.mockResolvedValue(true);
  mocks.search.mockReturnValue('');
  mocks.choices.mockResolvedValue({ clients: [], repositories: [] });
  mocks.apps.mockResolvedValue({ apps: [] });
  mocks.designs.mockResolvedValue({ approved: null, proposed: null });
  mocks.models.mockReturnValue({
    providers: [{ name: 'openai', label: 'OpenAI', models: [{ id: 'small', label: 'Small' }] }],
  });
});

it('shows the page of this exact version with no access to the app, and downloads it', async () => {
  open();
  const page = await screen.findByTitle('Page for Kyoto trip');
  expect(page).toHaveAttribute('srcdoc', 'html file');
  expect(page).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
  expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
    'p',
    digest,
    'html',
    'document',
    expect.any(AbortSignal)
  );
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(mocks.download).toHaveBeenCalledWith(expect.objectContaining({ content: 'html file' }));
});

it.each([
  ['Markdown', 'markdown'],
  ['YAML', 'yaml'],
])('copies the %s on screen', async (label, format) => {
  open();
  fireEvent.click(screen.getByRole('tab', { name: label }));
  expect(await screen.findByText(`${format} file`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect(await screen.findByText('Copied.')).toBeInTheDocument();
  expect(mocks.copy).toHaveBeenCalledWith(`${format} file`);
});

it('gives the full YAML, and says so, when a plain file cannot hold the version', async () => {
  mocks.fetch.mockImplementation(async (_project, _digest, format, scope) => {
    if (format === 'yaml' && scope === 'document') {
      throw new ApiError('INVALID_REQUEST', 'This State has relations');
    }
    return { format, scope, content: `${scope} ${format}` };
  });
  open();
  fireEvent.click(screen.getByRole('tab', { name: 'YAML' }));
  expect(await screen.findByText('full-state-value yaml')).toBeVisible();
  expect(screen.getByText(/this is the full file/)).toBeVisible();
});

it('says when a version cannot load or be copied, and tries again', async () => {
  mocks.fetch.mockRejectedValueOnce(new Error('offline'));
  mocks.copy.mockResolvedValue(false);
  open();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this version');
  expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByTitle('Page for Kyoto trip')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Markdown' }));
  await screen.findByText('markdown file');
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not copy'));
});

const link = (id: string, project = 'p') => ({ id, token: `token-${id}`, project_id: project });

it('makes a public link only when asked, copies it and turns it off', async () => {
  mocks.list.mockResolvedValue([link('other', 'another-project')]);
  mocks.create.mockResolvedValue(link('1'));
  open(true);
  const create = await screen.findByRole('button', { name: 'Create public link' });
  expect(mocks.create).not.toHaveBeenCalled();
  fireEvent.click(create);
  expect(await screen.findByText('On, for anyone with the link')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Public link' }));
  expect(screen.getByRole('textbox', { name: 'Public link' })).toHaveValue(
    `${window.location.origin}/share/token-1`
  );
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith('commit', digest, 'p');
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  await waitFor(() =>
    expect(mocks.copy).toHaveBeenCalledWith(`${window.location.origin}/share/token-1`)
  );
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  expect(await screen.findByRole('button', { name: 'Create public link' })).toBeVisible();
  expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith('1');
});

it('keeps showing a link that could not be turned off', async () => {
  mocks.list.mockResolvedValue([link('1'), link('2')]);
  mocks.revoke.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'));
  open(true);
  await screen.findByRole('button', { name: 'Copy link' });
  fireEvent.click(screen.getByRole('button', { name: 'Public link' }));
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('It may still work');
  expect(screen.getByRole('textbox', { name: 'Public link' })).toHaveValue(
    `${window.location.origin}/share/token-2`
  );
});

it('offers no link to people who can only read', async () => {
  open();
  await screen.findByTitle('Page for Kyoto trip');
  expect(mocks.list).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Create public link' })).toBeNull();
});

const design = (name: string, extra = {}) => ({
  digest: `sha256:${name}`,
  page: `${name} page`,
  missing: [],
  not_shown: [],
  ...extra,
});
const shownPage = () => screen.findByTitle('Page for Kyoto trip');

it('opens on a proposed design and uses it only after a person says so', async () => {
  const proposed = design('new', { not_shown: ['trip/stays/*/nights'] });
  mocks.search.mockReturnValue('share=page');
  mocks.list.mockResolvedValue([]);
  mocks.designs.mockResolvedValueOnce({ approved: design('old'), proposed });
  mocks.designs.mockResolvedValue({ approved: proposed, proposed: null });
  render(
    <StateShareButton projectId="p" projectName="Kyoto trip" commitDigest={digest} canCreateLink />
  );
  const use = await screen.findByRole('button', { name: 'Use this design' });
  expect(await shownPage()).toHaveAttribute('srcdoc', 'new page');
  // A design that waits for a decision opens by itself.
  expect(screen.getByText('Waits for you · 1 field not shown')).toBeVisible();
  expect(screen.getByText('Not on this page: trip › stays › nights')).toBeVisible();
  // The public link still shows the design in use, so it is not offered beside another one.
  expect(screen.queryByRole('button', { name: 'Create public link' })).toBeNull();
  expect(mocks.approve).not.toHaveBeenCalled();
  fireEvent.click(use);
  expect(await screen.findByText('In use · 1 field not shown')).toBeVisible();
  expect(mocks.approve).toHaveBeenCalledExactlyOnceWith('p', 'sha256:new');
  expect(await screen.findByRole('button', { name: 'Create public link' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(mocks.download).toHaveBeenCalledWith(expect.objectContaining({ content: 'new page' }));
});

it('says when a design could not be approved and shows what is there now', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.approve.mockRejectedValue(new Error('changed'));
  mocks.designs.mockResolvedValueOnce({ approved: null, proposed: design('new') });
  mocks.designs.mockResolvedValue({ approved: null, proposed: design('newer') });
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Use this design' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('look at it again');
  await waitFor(async () => expect(await shownPage()).toHaveAttribute('srcdoc', 'newer page'));
});

it('shows readers the design in use, and says when a version does not fit it', async () => {
  mocks.designs.mockResolvedValue({ approved: design('old', { page: null }), proposed: null });
  open();
  expect(await screen.findByText(/no longer fits the design/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Design' }));
  expect(screen.queryByRole('button', { name: 'Stop using this design' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Default' }));
  expect(await shownPage()).toHaveAttribute('srcdoc', 'html file');
});

it('shows names and links only in the window, never in the file', async () => {
  mocks.designs.mockResolvedValue({
    approved: design('open', { checked_page: 'page with names' }),
    proposed: null,
  });
  open();
  await screen.findByRole('button', { name: 'Design' });
  expect(await shownPage()).toHaveAttribute('srcdoc', 'page with names');
  // A link may open the change, but the page still cannot run scripts or reach this app.
  expect(await shownPage()).toHaveAttribute(
    'sandbox',
    'allow-popups allow-popups-to-escape-sandbox'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(mocks.download).toHaveBeenCalledWith(expect.objectContaining({ content: 'open page' }));
});

const checked = (different: unknown[], wrongLinks = 0) => ({
  check: {
    total: 3,
    matched: 3 - different.length,
    different,
    links: { total: 6, matched: 6 - wrongLinks, different: [] },
  },
});

it('says how many values match, and lists the ones that differ instead of the page', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.designs.mockResolvedValueOnce({ approved: null, proposed: design('good', checked([])) });
  open(true);
  expect(await screen.findByText('3 of 3 values match')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  expect(screen.getByText('All 6 links lead to the right value.')).toBeVisible();
  cleanup();
  mocks.fetch.mockClear();

  mocks.designs.mockResolvedValueOnce({ approved: null, proposed: design('good', checked([], 1)) });
  open(true);
  await screen.findByText('3 of 3 values match');
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  expect(screen.getByText(/^1 of 6 links led to another value/)).toBeVisible();
  cleanup();
  mocks.fetch.mockClear();

  const wrong = { place: ['budget', 'total'], shown: '20', approved: '19' };
  const bad = design('bad', { page: null, checked_page: null, ...checked([wrong]) });
  mocks.designs.mockResolvedValue({ approved: null, proposed: bad });
  open(true);
  expect(await screen.findByText(/differ from the committed version/)).toBeVisible();
  const list = screen.getByRole('list', { name: 'Values that differ' });
  expect(list).toHaveTextContent('budget › total');
  expect(list).toHaveTextContent('19');
  expect(list).toHaveTextContent('20');
  expect(screen.getByText('2 of 3 values match')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Use this design' })).toBeDisabled();
});

it('opens the YAML at the lines of one value', async () => {
  const content = 'trip:\n  days:\n    - "one"\n    - "two"\n  total: 19\n';
  mocks.fetch.mockResolvedValue({ format: 'yaml', scope: 'document', content });
  const show = (line: string) => {
    mocks.search.mockReturnValue(new URLSearchParams({ share: 'yaml', line }).toString());
    render(
      <StateShareButton
        projectId="p"
        projectName="Kyoto trip"
        commitDigest={digest}
        canCreateLink={false}
      />
    );
    return screen.findByRole('dialog');
  };
  const marked = (dialog: HTMLElement) => dialog.querySelector('mark')?.textContent;
  let dialog = await show('["trip","total"]');
  await waitFor(() => expect(marked(dialog)).toBe('  total: 19'));
  // The file itself does not change.
  expect(dialog.querySelector('pre')?.textContent).toBe(content.replace('19\n', '19'));
  cleanup();
  dialog = await show('["trip","days","1"]');
  await waitFor(() => expect(marked(dialog)).toBe('    - "two"'));
  cleanup();
  dialog = await show('nonsense');
  await waitFor(() => expect(dialog.querySelector('pre')?.textContent).toBe(content));
  expect(marked(dialog)).toBeUndefined();
});

const server = 'https://t3x.example.test/mcp';
const codex = { id: 'https://chatgpt.com/oauth/codex/client.json', name: 'Codex' };
const app = (extra: object) => ({
  id: 'one',
  clientName: 'Claude',
  mode: 'prepare',
  allProjects: false,
  projects: [{ id: 'p', name: 'Kyoto trip' }],
  ...extra,
});

it("connects a person's own Claude or Codex, and copies the request to send", async () => {
  mocks.list.mockResolvedValue([]);
  mocks.choices.mockResolvedValue({
    resourceUrl: server,
    clients: [
      { id: 'c', name: 'Claude' },
      { ...codex, nativeLoopback: true },
    ],
    repositories: [],
  });
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Claude' }));
  expect(screen.getByText(server)).toBeVisible();
  expect(screen.getByRole('link', { name: /Claude’s connectors/ })).toHaveAttribute(
    'href',
    'https://claude.ai/customize/connectors'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Connect Codex' }));
  expect(screen.queryByText(server)).toBeNull();
  expect(screen.getByText(`codex mcp add t3x-remote --url ${server}`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy this request' }));
  expect(mocks.copy).toHaveBeenCalledWith(
    `Use T3X to design a page for Kyoto trip, and send it to me for approval. ${PAGE_DESIGN_PROMPT}`
  );
  // The same prompt goes to a person's own AI, and an empty one adds nothing.
  const prompt = screen.getByRole('textbox', { name: 'Design prompt' });
  for (const [text, end] of [
    ['Like a poster', ' Like a poster'],
    ['', ''],
  ]) {
    fireEvent.change(prompt, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy this request' }));
    expect(mocks.copy).toHaveBeenLastCalledWith(
      `Use T3X to design a page for Kyoto trip, and send it to me for approval.${end}`
    );
  }
});

it.each([
  ['may propose here', {}, true],
  ['may propose everywhere', { allProjects: true, projects: [] }, true],
  ['may only read', { mode: 'read' }, false],
  ['works on another project', { projects: [{ id: 'other', name: 'Other' }] }, false],
])('counts an app that %s as connected: %s', async (_name, extra, connected) => {
  mocks.list.mockResolvedValue([]);
  mocks.apps.mockResolvedValue({ apps: [app(extra)] });
  mocks.choices.mockResolvedValue({
    resourceUrl: server,
    clients: [{ id: 'c', name: 'Claude' }, codex],
    repositories: [],
  });
  open(true);
  expect(
    await (connected
      ? screen.findByRole('button', { name: 'Copy request' })
      : screen.findByRole('button', { name: 'Connect Claude' }))
  ).toBeVisible();
  expect(screen.queryAllByText('Connected')).toHaveLength(connected ? 1 : 0);
  // This server does not accept Codex's own sign-in, so it is not offered.
  expect(screen.queryByRole('button', { name: 'Connect Codex' })).toBeNull();
});

it('still gives the request without any app to connect, and nothing to readers', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.choices.mockRejectedValue(new Error('not set up'));
  open(true);
  expect(await screen.findByRole('button', { name: 'Copy request' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull();
  cleanup();
  mocks.fetch.mockClear();
  open();
  await shownPage();
  expect(screen.queryByRole('region', { name: 'Design this page' })).toBeNull();
});

it('shows a design that arrives while the person is in the other app', async () => {
  mocks.list.mockResolvedValue([]);
  open(true);
  await screen.findByRole('button', { name: 'Copy request' });
  mocks.designs.mockRejectedValueOnce(new Error('offline'));
  fireEvent(document, new Event('visibilitychange'));
  mocks.designs.mockResolvedValue({ approved: null, proposed: design('sent') });
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByRole('button', { name: 'Use this design' })).toBeVisible();
  expect(await shownPage()).toHaveAttribute('srcdoc', 'sent page');
  expect(screen.queryByRole('button', { name: 'Copy request' })).toBeNull();
});

it('starts with the default page, and says that the look is the T3X default', async () => {
  mocks.list.mockResolvedValue([]);
  open(true);
  expect(await screen.findByRole('region', { name: 'Design with your own AI' })).toBeVisible();
  expect(await shownPage()).toHaveAttribute('srcdoc', 'html file');
  expect(screen.getByText('T3X default')).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Default' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
});

it('lets T3X design the page, also while Share is closed', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.plan.mockReturnValue(null);
  let finish = () => {};
  mocks.generate.mockReturnValue(
    new Promise<void>((done) => {
      finish = done;
    })
  );
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: /^T3X/ }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Model' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Small' }));
  // The closed row says it too.
  expect(screen.getAllByText('Small').some((text) => !text.closest('[role=combobox]'))).toBe(true);
  const prompt = screen.getByRole('textbox', { name: 'Design prompt' });
  expect(prompt).toHaveValue(PAGE_DESIGN_PROMPT);
  fireEvent.change(prompt, { target: { value: ' calm ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Design this page' }));
  expect(await screen.findByText('Designing…')).toBeVisible();
  expect(mocks.generate).toHaveBeenCalledWith(expect.any(String), digest, {
    wishes: 'calm',
    model: 'openai:small',
  });

  cleanup();
  mocks.fetch.mockClear();
  open(true);
  expect(await screen.findByText('Designing…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Design this page' })).toBeDisabled();
  mocks.designs.mockResolvedValue({ approved: null, proposed: design('made') });
  finish();
  expect(await screen.findByRole('button', { name: 'Use this design' })).toBeVisible();
  expect(mocks.generate).toHaveBeenCalledTimes(1);
});

it('says when a design did not finish, or why T3X may not start one', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.plan.mockReturnValue({ name: 'Pro', paid: true });
  mocks.generate.mockRejectedValueOnce(new ApiError('PROVIDER_UNAVAILABLE', 'upstream 502'));
  open(true);
  const button = await screen.findByRole('button', { name: 'Design this page' });
  fireEvent.click(button);
  expect(await screen.findByText('Did not finish')).toHaveAttribute('role', 'alert');
  mocks.generate.mockRejectedValueOnce(new ApiError('RATE_LIMITED', 'Used up until the 1st.'));
  fireEvent.click(button);
  expect(await screen.findByText('Used up until the 1st.')).toBeVisible();
});

it('offers Pro to a free plan only when it can be bought', async () => {
  mocks.list.mockResolvedValue([]);
  mocks.plan.mockReturnValue({ name: 'Free', paid: false });
  mocks.upgrade.mockReturnValue(<a href="/settings/usage">Upgrade</a>);
  open(true);
  expect(await screen.findByRole('link', { name: 'Upgrade' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Design this page' })).toBeNull();
  cleanup();
  mocks.fetch.mockClear();
  mocks.upgrade.mockReturnValue(null);
  open(true);
  await screen.findByRole('button', { name: 'Copy request' });
  expect(screen.queryByText('T3X Pro')).toBeNull();
});
