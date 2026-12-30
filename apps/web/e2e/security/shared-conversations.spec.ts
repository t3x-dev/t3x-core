import type { Browser, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { waitForRequestBudget } from '../fixtures/api-helpers';
import { mockConfiguredExtractionModel } from '../fixtures/mock-model';

const authEnabled = process.env.T3X_E2E_AUTH_ENABLED === '1';
const run = Date.now().toString(36).slice(-5);

/** A person signed in to a browser of their own. */
async function person(browser: Browser, name: string, address: string) {
  const context = await browser.newContext({
    baseURL: process.env.WEBUI_URL,
    extraHTTPHeaders: { 'x-forwarded-for': address },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const username = `${name}-${run}`;
  await page.goto('/login');
  const api = async <T = Record<string, never>>(method: string, path: string, data?: unknown) => {
    const response = await page.evaluate(
      async (input) => {
        const result = await fetch(`/api/v1${input.path}`, {
          method: input.method,
          headers: input.data ? { 'Content-Type': 'application/json' } : {},
          body: input.data ? JSON.stringify(input.data) : undefined,
        });
        return { status: result.status, body: await result.json() };
      },
      { method, path, data }
    );
    return { status: response.status, data: response.body.data as T };
  };
  await page.getByRole('link', { name: 'Create account', exact: true }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(`${name}-password-123`);
  await page.getByLabel(/Display name/).fill(name);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL('/onboarding/namespace');
  await page.getByLabel('Personal namespace').fill(username);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(`/${username}`);

  await mockConfiguredExtractionModel(page);
  // The page saves each message. Only the words of the model are made up here.
  await page.route('**/source-chat/assistant/stream', async (route) => {
    const { conversation_id } = route.request().postDataJSON();
    const project_id = /projects\/([^/]+)/.exec(route.request().url())![1];
    const content = `I can help ${name} with that.`;
    const saved = await api<{ turn_hash: string }>('POST', '/turns', {
      project_id,
      conversation_id,
      role: 'assistant',
      content,
    });
    expect(saved.status).toBe(201);
    const events = [
      { type: 'text', content },
      { type: 'done', content, turnHash: saved.data.turn_hash, reason: 'completed' },
    ];
    await route.fulfill({
      contentType: 'text/event-stream',
      body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
    });
  });
  return { page, api, username, close: () => context.close() };
}

async function say(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('log').getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop reply' })).toHaveCount(0);
}

test.describe('conversations of a project with several people', () => {
  test.skip(!authEnabled, 'Run through pnpm e2e:auth with authentication enabled.');

  test('are private until their owner shares a link, which members can only read', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    await waitForRequestBudget(request, 'fresh');
    const [ann, bo, vi] = await Promise.all([
      person(browser, 'ann', '198.51.100.20'),
      person(browser, 'bo', '198.51.100.21'),
      person(browser, 'vi', '198.51.100.22'),
    ]);
    const shot = (page: Page, name: string) =>
      page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' });
    try {
      const created = await ann.api<{ project_id: string; canonical_path: string }>('POST', '/projects', {
        name: 'Japan-trip',
        namespace: ann.username,
      });
      expect(created.status).toBe(201);
      const id = created.data.project_id;
      for (const [who, role] of [
        [bo, 'editor'],
        [vi, 'viewer'],
      ] as const) {
        const invited = await ann.api<{ invitation: { invitation_id: string } }>(
          'POST',
          `/projects/${id}/invitations`,
          {
            recipient: { username: who.username },
            role,
            expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          }
        );
        expect(invited.status).toBe(201);
        const accepted = await who.api(
          'POST',
          `/invitations/${invited.data.invitation.invitation_id}/accept`
        );
        expect(accepted.status).toBe(200);
      }
      const workspace = `${created.data.canonical_path}/workspace-shell`;

      // Ann's chat is hers alone, and Bo's own workspace says nothing about it.
      await ann.page.goto(workspace);
      await say(ann.page, 'Hotels in Kyoto');
      const listed = await ann.api<{ conversations: { conversation_id: string }[] }>(
        'GET',
        `/conversations?project_id=${id}`
      );
      const conversation = listed.data.conversations[0]!.conversation_id;
      const link = `/project/${id}/sources/conversations/${conversation}?view=chat`;
      await bo.page.goto(link);
      await expect(bo.page.getByText("This chat isn't shared with you")).toBeVisible();
      await expect(bo.page.getByText('Hotels in Kyoto')).toHaveCount(0);

      await ann.page.getByRole('button', { name: 'Share', exact: true }).click();
      await expect(ann.page.getByText('Only you can see this chat')).toBeVisible();
      await shot(ann.page, '1-private');
      await ann.page.getByRole('button', { name: 'Share and copy link' }).click();
      const field = ann.page.getByRole('textbox', { name: 'Link to this chat' });
      await expect(field).toHaveValue(new URL(link, ann.page.url()).href);
      await expect(ann.page.getByRole('button', { name: 'Link copied' })).toBeVisible();
      await shot(ann.page, '2-shared');
      await ann.page.keyboard.press('Escape');

      // Both an editor and a reader can read it, also what Ann writes later, and not write in it.
      await say(ann.page, 'Near the station, please');
      for (const who of [bo, vi]) {
        await who.page.goto(link);
        await expect(who.page.getByText('Hotels in Kyoto').first()).toBeVisible();
        await expect(who.page.getByText('Near the station, please').first()).toBeVisible();
        const message = {
          project_id: id,
          conversation_id: conversation,
          role: 'user',
          content: 'Hello',
        };
        expect([403, 404]).toContain((await who.api('POST', '/turns', message)).status);
        const seen = await who.api('GET', `/conversations?project_id=${id}`);
        expect(JSON.stringify(seen.data)).not.toContain('Hotels');
      }
      await shot(bo.page, '3-bo-reads');
      await expect(bo.page.getByRole('textbox')).toHaveCount(0);

      await vi.page.setViewportSize({ width: 390, height: 800 });
      await shot(vi.page, '5-reader-phone');
      // On a phone the card stays inside the screen.
      await ann.page.setViewportSize({ width: 390, height: 800 });
      await ann.page.getByRole('button', { name: 'Shared', exact: true }).click();
      await expect(ann.page.getByRole('dialog')).toBeInViewport({ ratio: 1 });
      await shot(ann.page, '4-phone');

      await ann.page.getByRole('button', { name: 'Stop sharing' }).click();
      await expect(ann.page.getByText('Only you can see this chat')).toBeVisible();
      await bo.page.reload();
      await expect(bo.page.getByText("This chat isn't shared with you")).toBeVisible();
      await expect(bo.page.getByText('Hotels in Kyoto')).toHaveCount(0);
    } finally {
      await Promise.all([ann, bo, vi].map((who) => who.close()));
    }
  });
});
