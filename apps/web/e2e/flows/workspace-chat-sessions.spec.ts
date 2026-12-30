import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import {
  API_BASE,
  cleanupProject,
  createTestConversation,
  createTestProject,
  createTestTurn,
} from '../fixtures/api-helpers';
import { mockConfiguredExtractionModel } from '../fixtures/mock-model';
import { expect, test } from '../fixtures/test';

test('keeps drafts and runs with their chat, restores archived history and replays an unconfirmed first send once', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const { projectId } = await createTestProject(
    request,
    `Chat sessions ${randomUUID().slice(0, 8)}`
  );
  const workspaceId = 'workspace_branch:main';
  const endpoint = `${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`;
  try {
    const a = await createTestConversation(request, projectId, 'Conversation A');
    const b = await createTestConversation(request, projectId, 'Conversation B');
    await createTestTurn(request, projectId, a, 'user', 'History for A');
    await createTestTurn(request, projectId, b, 'user', 'History for B');
    const seeded = await request.patch(endpoint, {
      data: {
        workspace: {
          id: workspaceId,
          projectId,
          title: 'Main workspace',
          targetBranch: 'main',
          status: 'draft',
          summary: '',
          updatedAt: new Date().toISOString(),
          baseCommitHash: null,
          sourceBundle: [a, b].map((id) => ({
            id: `chat:${id}`,
            type: 'chat',
            title: 'Compose assistant',
            conversationId: id,
          })),
          schemaBindings: [],
          schemaCandidate: { summary: '', fields: [] },
          schemaReview: { verdict: 'ready', summary: '', gaps: [] },
          yopsDraft: { id: 'chat-draft', operations: [] },
          outputTargets: [],
        },
      },
    });
    expect(seeded.ok(), await seeded.text()).toBe(true);
    const workspace = (await seeded.json()).data.workspace;
    const initialized = await request.post(`${endpoint}/authoring`, {
      data: {
        request_id: randomUUID(),
        expected_workspace_revision: workspace.revision,
        expected_ref_head: null,
      },
    });
    expect(initialized.ok(), await initialized.text()).toBe(true);
    // Sending a message records the chat in its draft. These two were made without a message here.
    for (const id of [b, a]) {
      const linked = await request.put(`${endpoint}/source-chat/archive`, {
        data: { conversation_id: id, archived: false },
      });
      expect(linked.ok(), await linked.text()).toBe(true);
    }
    await mockConfiguredExtractionModel(page);
    await page.route('**/api/v1/chat', (route) =>
      route.fulfill({
        json: { success: true, data: { content: 'Fresh conversation' } },
      })
    );
    // The real page saves each user turn. Only the model response is held open
    // so the test can switch chats and observe which request receives Stop.
    const stopped: string[] = [];
    await page.exposeFunction('observeChatStop', (id: string) => stopped.push(id));
    await page.addInitScript(() => {
      const original = window.fetch;
      window.fetch = (input, init) => {
        if (!String(input).endsWith('/source-chat/assistant/stream')) return original(input, init);
        const id = JSON.parse(String(init?.body)).conversation_id as string;
        const encoder = new TextEncoder();
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                const event = (data: object) =>
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
                event({ type: 'text', content: `Streaming ${id}` });
                const finish = () => {
                  event({ type: 'done', content: `Finished ${id}`, turnHash: `reply-${id}` });
                  controller.close();
                };
                window.addEventListener(`finish-${id}`, finish, { once: true });
                init?.signal?.addEventListener(
                  'abort',
                  () => {
                    window.removeEventListener(`finish-${id}`, finish);
                    void (
                      window as unknown as { observeChatStop(id: string): Promise<void> }
                    ).observeChatStop(id);
                    controller.error(new DOMException('Stopped', 'AbortError'));
                  },
                  { once: true }
                );
              },
            }),
            { headers: { 'Content-Type': 'text/event-stream' } }
          )
        );
      };
    });
    await page.setViewportSize({ width: 1480, height: 960 });
    let releaseHistory!: () => void;
    const initialHistory = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    await page.route('**/source-chat/archive', async (route) => {
      await initialHistory;
      await route.continue();
    });
    await page.goto(
      `/project/${projectId}?tab=workspace-shell`
    );
    const sidebar = page.getByRole('navigation', { name: 'Conversations', exact: true });
    const actions = (name: string) =>
      sidebar.getByRole('button', { name: `Actions for ${name}`, exact: true });
    const discard = async (name: string) => {
      await actions(name).click();
      await page.getByRole('menuitem', { name: 'Discard unsent chat' }).click();
      await sidebar.getByRole('button', { name: 'Discard', exact: true }).click();
      await expect(sidebar.getByRole('button', { name, exact: true })).toHaveCount(0);
    };
    const select = (name: string) => sidebar.getByRole('button', { name, exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Message' });
    const stop = page.getByRole('button', { name: 'Stop reply' });
    const send = page.getByRole('button', { name: 'Send message' });
    const earlyInput = 'Typed before the chat list loaded';
    try {
      await expect(sidebar.getByRole('button', { name: 'Conversation A', exact: true })).toHaveCount(
        0
      );
      await input.fill(earlyInput);
    } finally {
      releaseHistory();
    }
    await expect(
      sidebar.getByRole('button', { name: 'Conversation A', exact: true })
    ).toBeVisible();
    await expect(sidebar.getByRole('button', { name: earlyInput, exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(input).toHaveValue(earlyInput);
    await page.reload();
    await expect(input).toHaveValue(earlyInput);
    await discard(earlyInput);
    await select('Conversation A');
    await expect(page.getByText('History for A', { exact: true })).toBeVisible();
    await input.fill('Unsent A');
    await select('Conversation B');
    await expect(input).toHaveValue('');
    await expect(page.getByText('History for B', { exact: true })).toBeVisible();
    await select('Conversation A');
    await expect(input).toHaveValue('Unsent A');
    await send.click();
    await expect(page.getByText(`Streaming ${a}`, { exact: true })).toBeVisible();
    await select('Conversation B');
    await expect(stop).toHaveCount(0);
    await expect(page.getByText(`Streaming ${a}`, { exact: true })).toHaveCount(0);
    await input.fill('Run B separately');
    await send.click();
    await expect(page.getByText(`Streaming ${b}`, { exact: true })).toBeVisible();
    await stop.click();
    await expect.poll(() => stopped).toEqual([b]);
    await select('Conversation A');
    await expect(stop).toBeVisible();
    await expect(page.getByText(`Streaming ${a}`, { exact: true })).toBeVisible();
    await page.evaluate((id) => window.dispatchEvent(new Event(`finish-${id}`)), a);
    await expect(page.getByText(`Finished ${a}`, { exact: true })).toBeVisible();

    await sidebar.getByRole('button', { name: 'Actions for Conversation B' }).click();
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
    await expect(sidebar.getByRole('button', { name: 'Actions for Conversation B' })).toHaveCount(
      0
    );
    await page.reload();
    await expect(page.getByText('History for A', { exact: true })).toBeVisible();
    await sidebar.getByRole('button', { name: /^Archived/ }).click();
    await actions('Conversation B').click();
    const restore = page.getByRole('menuitem', { name: 'Restore' });
    await expect(restore).toBeVisible();
    if (process.env.T3X_CHAT_SCREENSHOTS) {
      await page.screenshot({
        path: path.join(process.env.T3X_CHAT_SCREENSHOTS, 'chat-archive-desktop.png'),
      });
    }
    await restore.click();
    await select('Conversation B');
    await expect(page.getByText('History for B', { exact: true })).toBeVisible();
    const projectChats = async () => {
      const result = await request.get(`${API_BASE}/conversations`, {
        params: { project_id: projectId },
      });
      expect(result.ok()).toBe(true);
      return (await result.json()).data.conversations;
    };
    const existingCount = (await projectChats()).length;
    await sidebar.getByRole('button', { name: 'New chat', exact: true }).click();
    await expect(input).toHaveValue('');
    const draftText = 'Keep this unsent draft';
    await input.fill(draftText);
    await input.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File(['draft attachment'], 'draft-notes.txt', { type: 'text/plain' })
      );
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
      );
    });
    const attachment = page.getByRole('button', { name: 'Remove draft-notes.txt' });
    await expect(attachment).toBeVisible();
    await sidebar.getByRole('button', { name: 'New chat', exact: true }).click();
    await expect(input).toHaveValue('');
    await expect(attachment).toHaveCount(0);
    await page.reload();
    await select(draftText);
    await expect(input).toHaveValue(draftText);
    await expect(attachment).toBeVisible();
    await discard(draftText);
    await sidebar.getByRole('button', { name: 'New chat', exact: true }).click();
    await expect(input).toHaveValue('');
    await expect(attachment).toHaveCount(0);
    expect((await projectChats()).length).toBe(existingCount);
    const retryText = 'Recover this first message after a lost receipt';
    const requestIds: string[] = [];
    let savedId = '';
    await page.route('**/source-chat/messages', async (route) => {
      const payload = route.request().postDataJSON();
      if (payload.content !== retryText) return route.continue();
      requestIds.push(payload.request_id);
      if (requestIds.length !== 1) return route.continue();
      const recorded = await route.fetch();
      expect(recorded.ok(), await recorded.text()).toBe(true);
      savedId = (await recorded.json()).data.conversation_id;
      await route.abort('connectionreset');
    });
    await input.fill(retryText);
    await send.click();
    const retry = page.getByRole('button', { name: 'Retry message' });
    await expect(retry).toBeVisible();
    await page.reload();
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.getByText(`Streaming ${savedId}`, { exact: true })).toBeVisible();
    expect(requestIds).toHaveLength(2);
    expect(new Set(requestIds).size).toBe(1);
    expect((await projectChats()).length).toBe(existingCount + 1);
    const savedTurns = await request.get(`${API_BASE}/turns`, {
      params: { conversation_id: savedId },
    });
    expect(
      (await savedTurns.json()).data.turns.filter(
        (turn: { content: string }) => turn.content === retryText
      )
    ).toHaveLength(1);
    await stop.click();

    const remove = async (actions: Locator, id: string) => {
      await actions.click();
      await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      const deleted = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(`/conversations/${id}`) &&
          response.request().method() === 'DELETE'
      );
      await sidebar.getByRole('button', { name: 'Delete', exact: true }).click();
      expect((await deleted).status()).toBe(200);
      expect((await request.get(`${API_BASE}/conversations/${id}`)).status()).toBe(404);
      const refreshed = await request.get(endpoint);
      expect(refreshed.ok()).toBe(true);
      expect((await refreshed.json()).data.workspace.sourceBundle).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ type: 'chat', conversationId: id })])
      );
      await expect(actions).toHaveCount(0);
    };
    await remove(
      sidebar.getByRole('button', { name: 'Actions for Fresh conversation', exact: true }),
      savedId
    );
    const sendPrepared = async () => {
      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith('/source-chat/messages') && response.request().method() === 'POST'
      );
      await send.click();
      const turn = await saved;
      expect(turn.ok(), await turn.text()).toBe(true);
      const newId = (await turn.json()).data.conversation_id as string;
      await expect(page.getByText(`Streaming ${newId}`, { exact: true })).toBeVisible();
      await stop.click();
      return newId;
    };
    const firstSend = async (message: string) => {
      await expect(input).toHaveValue('');
      await input.fill(message);
      return sendPrepared();
    };
    for (const [name, id] of [
      ['Conversation B', b],
      ['Conversation A', a],
    ]) {
      await remove(sidebar.getByRole('button', { name: `Actions for ${name}` }), id);
    }
    const freshId = await firstSend('After deleting the last chat');
    expect([a, b]).not.toContain(freshId);
    await remove(sidebar.getByRole('button', { name: /^Actions for / }), freshId);
    await page.reload();
    await expect(input).toBeEnabled();
    const reloadedId = await firstSend('After reloading the empty workspace chat');
    expect([a, b, freshId]).not.toContain(reloadedId);
    // Both drafts were composed against the same Workspace revision.
    const newChat = sidebar.getByRole('button', { name: 'New chat', exact: true });
    const preparedA = 'First of two prepared chats';
    const preparedB = 'Second of two prepared chats';
    await newChat.click();
    await input.fill(preparedA);
    await newChat.click();
    await input.fill(preparedB);
    await select(preparedA);
    await expect(input).toHaveValue(preparedA);
    const savedA = await sendPrepared();
    await select(preparedB);
    await expect(input).toHaveValue(preparedB);
    expect(await sendPrepared()).not.toBe(savedA);
    if (process.env.T3X_CHAT_SCREENSHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(input).toBeVisible();
      await page.screenshot({
        path: path.join(process.env.T3X_CHAT_SCREENSHOTS, 'chat-mobile.png'),
      });
    }
  } finally {
    await cleanupProject(request, projectId);
  }
});
