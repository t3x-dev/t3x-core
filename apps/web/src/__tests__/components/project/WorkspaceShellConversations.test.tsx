// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConversationSidebar } from '@/components/workspace-shell/ConversationSidebar';
import { ConversationList } from '@/components/workspace-shell/live/ConversationList';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import {
  useSourceThreadSessionState,
  useWorkspaceAssistantSession,
} from '@/hooks/sourceThreads/sourceThreadSession';
import { useShellConversations } from '@/hooks/workspaces/useShellConversations';
import { useWorkspaceChatNavigation } from '@/hooks/workspaces/useWorkspaceChatNavigation';
import { useWorkspaceChatRevision } from '@/hooks/workspaces/useWorkspaceChatRevision';
import { useWorkspaceConversations } from '@/hooks/workspaces/useWorkspaceConversations';
import type { Conversation } from '@/types/api';

const api = vi.hoisted(() => ({
  page: vi.fn(),
  one: vi.fn(),
  archive: vi.fn(),
  membership: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  messages: vi.fn(),
}));
vi.mock('@/infrastructure/workspaceChatMessages', () => ({
  fetchWorkspaceChatArchive: api.membership,
  setWorkspaceChatArchived: api.archive,
}));
vi.mock('@/queries/sourceEvidence', () => ({ fetchConversationSourceEvidence: api.messages }));
vi.mock('@/queries/conversations', () => ({
  fetchConversation: api.one,
  fetchConversations: api.page,
}));
vi.mock('@/commands/conversations', () => ({
  updateConversation: api.update,
  deleteConversation: api.remove,
}));

const projectId = 'flight';
const candidate = getProjectWorkspaceStarterCandidate(projectId);
const workspaceId = candidate.id;
const key = `t3x-workspace-chat-folders:${projectId}:${workspaceId}`;
let chats: Conversation[];
let memberIds: string[];
let archivedIds: string[];

function Sidebar({ canEdit = true }: { canEdit?: boolean }) {
  const navigation = useWorkspaceChatNavigation(projectId, workspaceId);
  const list = useWorkspaceConversations(projectId, true, workspaceId);
  const { acknowledge, revision } = useWorkspaceChatRevision(navigation.scope, 7);
  const history = useShellConversations({
    navigation,
    list,
    candidate,
    canEdit,
    acknowledge,
    view: {
      sources: [{ id: 'chat:a', type: 'chat', conversationId: 'a', title: 'Old title' }],
    },
  });
  const id = navigation.selected?.kind === 'conversation' ? navigation.selected.id : undefined;
  const current = id ?? 'draft:' + navigation.draftKey;
  const thread = useWorkspaceAssistantSession(projectId, workspaceId, id, navigation.draftKey);
  const [input, setInput] = useSourceThreadSessionState(thread, 'history.input', '');
  const [, setSending] = useSourceThreadSessionState(thread, 'stream.running', false);
  const sidebar = useConversationSidebar({
    open: true,
    allowCreate: canEdit,
    onCreate: () => navigation.openDraft(),
    onClose: () => {},
    restoreFocus: () => {},
    renderList: (query, visit) => (
      <ConversationList
        history={history}
        query={query}
        current={current}
        onSelect={(target) =>
          visit(() =>
            navigation.select(
              target.startsWith('draft:')
                ? { kind: 'draft', id: target.slice(6) }
                : { kind: 'conversation', id: target }
            )
          )
        }
        onStart={(folder) => visit(() => navigation.openDraft(folder))}
      />
    ),
  });
  return (
    <>
      {sidebar}
      <output aria-label="Revision">{revision}</output>
      <output aria-label="Folder">{navigation.folder?.name}</output>
      <input aria-label="Message" value={input} onChange={(e) => setInput(e.target.value)} />
      <button type="button" onClick={() => setSending(true)}>
        Begin stream
      </button>
    </>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  memberIds = ['a', 'b', 'c'];
  archivedIds = ['c'];
  const record = (id: string, title: string) => ({
    project_id: projectId,
    conversation_id: id,
    title,
    created_at: '2026-10-10',
    metadata: { workspace_id: workspaceId, untouched: 'preserved' },
  });
  chats = [
    record('a', 'Trip'),
    record('b', 'Tickets'),
    record('c', 'Luggage'),
    record('else', 'Another workspace'),
  ];
  api.page.mockImplementation(async () => ({ conversations: chats, limit: 20, offset: 0 }));
  api.one.mockImplementation(async (id) => chats.find((row) => row.conversation_id === id));
  api.membership.mockImplementation(async () => ({
    conversation_ids: memberIds,
    archived_ids: archivedIds,
  }));
  api.archive.mockImplementation(async (_project, _ws, id, value) => {
    archivedIds = value ? [...archivedIds, id] : archivedIds.filter((current) => current !== id);
  });
  api.update.mockImplementation(async (id, patch) => {
    chats = chats.map((row) => (row.conversation_id === id ? { ...row, ...patch } : row));
    return chats.find((row) => row.conversation_id === id);
  });
  api.remove.mockImplementation(async (id) => {
    memberIds = memberIds.filter((current) => current !== id);
    chats = chats.filter((row) => row.conversation_id !== id);
    return { previous_workspace_revision: 7, workspace_revision: 8 };
  });
});
afterEach(cleanup);
function btn(name: string | RegExp) {
  return screen.getByRole('button', { name });
}
function click(name: string | RegExp) {
  fireEvent.click(btn(name));
}
async function action(label: string, name: string) {
  fireEvent.keyDown(btn('Actions for ' + label), { key: 'ArrowDown' });
  const item = await screen.findByRole('menuitem', { name });
  fireEvent.click(item);
}
async function rename(label: string, value: string) {
  fireEvent.change(await screen.findByRole('textbox', { name: label }), { target: { value } });
  click('Save name');
  await waitFor(() => expect(screen.queryByRole('textbox', { name: label })).toBeNull());
}
async function start(canEdit = true) {
  render(<Sidebar canEdit={canEdit} />);
  await screen.findByRole('button', { name: 'Trip' });
  await waitFor(() => expect(api.membership).toHaveBeenCalled());
}

describe('live conversation organization', () => {
  it('opens the newest active workspace chat once and remembers an older selection on return', async () => {
    chats[1].created_at = '2026-10-11';
    chats[2].created_at = '2026-10-12'; // Archived
    chats[3].created_at = '2026-10-13'; // Another workspace
    await start();
    await waitFor(() => expect(btn('Tickets')).toHaveAttribute('aria-current', 'page'));
    click('Trip');
    cleanup();
    await start();
    expect(btn('Trip')).toHaveAttribute('aria-current', 'page');
    expect(api.update).not.toHaveBeenCalled();
  });

  it('returns to the last conversation after an unused New chat, keeping a real unsent draft on re-entry', async () => {
    chats[1].created_at = '2026-10-11';
    await start();
    click('Trip');
    click('New chat');
    click('New chat');
    expect(screen.queryByText('Unsent chat')).toBeNull();
    cleanup();
    await start();
    await waitFor(() => expect(btn('Trip')).toHaveAttribute('aria-current', 'page'));
    click('New chat');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Keep local' } });
    cleanup();
    await start();
    expect(screen.getByLabelText('Message')).toHaveValue('Keep local');
    expect(btn('Keep local')).toHaveAttribute('aria-current', 'page');
    expect(api.update).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it.each([
    'archived',
    'removed',
  ])('skips a remembered chat that was %s on another device', async (state) => {
    await start();
    click('Trip');
    cleanup();
    if (state === 'archived') archivedIds.push('a');
    else memberIds = memberIds.filter((id) => id !== 'a');
    render(<Sidebar />);
    await waitFor(() => expect(btn('Tickets')).toHaveAttribute('aria-current', 'page'));
    expect(api.remove).not.toHaveBeenCalled();
    expect(api.archive).not.toHaveBeenCalled();
  });

  it('restores the newest active member outside the first page without scanning project history', async () => {
    memberIds = ['c', 'b', 'a'];
    api.page.mockResolvedValue({
      conversations: Array.from({ length: 20 }, (_, i) => ({
        ...chats[3],
        conversation_id: 'else-' + i,
      })),
    });
    render(<Sidebar />);
    const current = await screen.findByRole('button', { name: 'Tickets' });
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(api.one).toHaveBeenCalledExactlyOnceWith('b');
    expect(api.page).toHaveBeenCalledTimes(1);
  });

  it('keeps a new chat chosen while workspace membership is loading', async () => {
    let finishLoading!: () => void;
    api.membership.mockReturnValueOnce(
      new Promise((resolve) => {
        finishLoading = () => resolve({ conversation_ids: memberIds, archived_ids: archivedIds });
      })
    );
    render(<Sidebar />);
    click('New chat');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Unsent' } });
    finishLoading();
    await screen.findByRole('button', { name: 'Tickets' });
    expect(btn('Unsent')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByLabelText('Message')).toHaveValue('Unsent');
  });

  it('filters by workspace membership and searches chat titles within it', async () => {
    await start();
    expect(screen.queryByText('Another workspace')).toBeNull();
    expect(screen.queryByText('Luggage')).toBeNull();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'tiCKET' } });
    expect(screen.queryByText('Trip')).toBeNull();
    click('Tickets');
    expect(search).toHaveValue('');
    expect(btn('Tickets')).toHaveAttribute('aria-current', 'page');
    await action('Tickets', 'Rename');
    await rename('Conversation name', 'Reservation');
    expect(api.update).toHaveBeenCalledWith('b', { title: 'Reservation' });
    expect(btn('Reservation')).toHaveAttribute('aria-current', 'page');
  });
  it('archives and restores the selected chat without losing its local input', async () => {
    await start();
    click('Trip');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Keep me' } });
    await action('Trip', 'Archive');
    await waitFor(() => expect(btn('Tickets')).toHaveAttribute('aria-current', 'page'));
    expect(api.archive).toHaveBeenCalledWith(projectId, workspaceId, 'a', true);
    expect(screen.getByLabelText('Message')).toHaveValue('');
    click(/Archived/);
    await action('Trip', 'Restore');
    await screen.findByRole('button', { name: 'Trip' });
    click('Trip');
    expect(screen.getByLabelText('Message')).toHaveValue('Keep me');
    expect(api.remove).not.toHaveBeenCalled();
  });
  it('confirms only the targeted chat, retains it after failure and advances the acknowledged revision on success', async () => {
    await start();
    click('Trip');
    await action('Trip', 'Delete');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(btn('Cancel')).toHaveFocus();
    fireEvent.keyDown(btn('Cancel'), { key: 'Enter', repeat: true });
    click('Cancel');
    expect(api.remove).not.toHaveBeenCalled();
    api.remove.mockRejectedValueOnce(new Error('Cannot delete now'));
    await action('Trip', 'Delete');
    click('Delete');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot delete now');
    expect(screen.getByLabelText('Revision')).toHaveTextContent('7');
    click('Delete');
    await waitFor(() => expect(screen.getByLabelText('Revision')).toHaveTextContent('8'));
    expect(api.remove).toHaveBeenLastCalledWith('a', workspaceId);
    expect(btn('Tickets')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText('Old title')).toBeNull();
    expect(screen.queryByText('Trip')).toBeNull();
  });
  it('supports legacy folders, off-page archived members, local drafts and metadata-safe folder removal', async () => {
    const folder = { id: 'folder:one', name: 'Plans', pinned: true };
    localStorage.setItem(key, JSON.stringify([folder]));
    for (const row of [chats[0], chats[2]])
      row.metadata = {
        ...row.metadata,
        workspace_folder_id: folder.id,
        workspace_folder_name: folder.name,
      };
    api.page.mockImplementation(async () => ({
      conversations: chats.filter((row) => row.conversation_id !== 'c'),
    }));
    await start();
    expect(within(screen.getByRole('region', { name: 'Plans' })).getByText('Trip')).toBeVisible();
    click('New chat in Plans');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Unsent text' } });
    await action('folder Plans', 'Rename');
    await rename('Folder name', 'Sunday');
    expect(screen.getByLabelText('Folder')).toHaveTextContent('Sunday');
    expect(api.one).toHaveBeenCalledWith('c');
    await action('folder Sunday', 'Remove folder');
    click('Remove');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Sunday' })).toBeNull());
    expect(screen.getByLabelText('Folder')).toBeEmptyDOMElement();
    expect(btn('Unsent text')).toHaveAttribute('aria-current', 'page');
    for (const chat of [chats[0], chats[2]])
      expect(chat.metadata).toEqual({ workspace_id: workspaceId, untouched: 'preserved' });
    expect(api.remove).not.toHaveBeenCalled();
    await action('Unsent text', 'Discard unsent chat');
    click('Discard');
    await waitFor(() => expect(screen.queryByText('Unsent text')).toBeNull());
    expect(api.remove).not.toHaveBeenCalled();
  });
  it('creates and pins a folder and moves a chat in and out', async () => {
    await start();
    click('New folder');
    await rename('Folder name', 'Flight');
    await action('folder Flight', 'Pin');
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key) ?? '[]')[0].pinned).toBe(true));
    async function move(name: string) {
      fireEvent.keyDown(btn('Actions for Tickets'), { key: 'ArrowDown' });
      fireEvent.keyDown(await screen.findByRole('menuitem', { name: 'Move to' }), {
        key: 'ArrowRight',
      });
      fireEvent.click(await screen.findByRole('menuitem', { name }));
    }
    await move('Flight');
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Flight' })).getByText('Tickets')
      ).toBeVisible()
    );
    await move('No folder');
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Recent conversations' })).getByText('Tickets')
      ).toBeVisible()
    );
    expect(chats[1].metadata).toEqual({ workspace_id: workspaceId, untouched: 'preserved' });
  });
  it('pins a chat above the others and keeps its other details', async () => {
    await start();
    await action('Trip', 'Pin');
    const pinned = await screen.findByRole('region', { name: 'Pinned conversations' });
    expect(within(pinned).getByRole('button', { name: 'Trip' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Trip' })).toHaveLength(1);
    expect(api.update).toHaveBeenCalledWith('a', {
      metadata: { workspace_id: workspaceId, untouched: 'preserved', workspace_pinned: true },
    });
    await action('Trip', 'Unpin');
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Pinned conversations' })).toBeNull()
    );
  });

  it('shares and copies a chat that is not open from its menu', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    chats[1].visibility = 'private';
    const turn = (role: string, content: string) => ({ role, content });
    api.messages
      .mockResolvedValueOnce({ turns: { items: [turn('user', 'Two seats')], total: 2 } })
      .mockResolvedValueOnce({ turns: { items: [turn('assistant', 'Done')], total: 2 } });
    await start();
    await action('Tickets', 'Copy as text');
    await screen.findByText('Copied');
    expect(writeText).toHaveBeenCalledWith(
      '# Tickets\n\n**You:**\n\nTwo seats\n\n**T3X:**\n\nDone\n'
    );
    expect(api.messages).toHaveBeenLastCalledWith(projectId, 'b', { limit: 100, offset: 1 });
    await action('Tickets', 'Share');
    const card = await screen.findByRole('dialog', { name: 'Tickets' });
    fireEvent.click(within(card).getByRole('button', { name: 'Share and copy link' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('b', { visibility: 'project' }));
    expect(await within(card).findByRole('button', { name: 'Link copied' })).toBeVisible();
  });

  it('keeps reader actions read-only', async () => {
    await start(false);
    click(/Archived/);
    expect(screen.getByText('Luggage')).toBeVisible();
    expect(screen.queryByRole('button', { name: /New chat|New folder|Actions for/ })).toBeNull();
    expect(api.remove).not.toHaveBeenCalled();
  });
  it('does not delete a chat still receiving a reply in the background', async () => {
    await start();
    click('Trip');
    click('Begin stream');
    click('Tickets');
    await action('Trip', 'Delete');
    click('Delete');
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish the pending message');
    expect(api.remove).not.toHaveBeenCalled();
  });
});
