import { cleanupProject } from '../fixtures/api-helpers';
import { mockConfiguredExtractionModel } from '../fixtures/mock-model';
import {
  createRenewedWorkspaceFixture,
  readWorkspace,
  WORKSPACE_PRD,
} from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';

test('Chat answers and proposal references preserve the original message and unsent input', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'chat references');
  try {
    await mockConfiguredExtractionModel(page);
    await page.route('**/api/v1/chat', (route) =>
      route.fulfill({
        json: { success: true, data: { content: 'Offline viewing' } },
      })
    );
    // The server owns the user turns and the real Draft. Supply deterministic
    // assistant events and a preview only, without contacting a model provider.
    const transitionId = 'trn_' + 'b'.repeat(32);
    const question = { question: 'Which field should change?', options: ['Title', 'Summary'] };
    const title = 'View downloaded projects offline';
    const turns: { user_turn_hash: string; selected_path?: string }[] = [];
    let workspaceRevision = 0;
    await page.route('**/source-chat/assistant/stream', async (route) => {
      const body = route.request().postDataJSON();
      turns.push(body);
      workspaceRevision = body.if_revision;
      const ask = turns.length === 1;
      const operation = {
        type: 'operation',
        operationId: 'step-' + turns.length,
        name: ask ? 'askClarification' : 'requestProposal',
      };
      const result = ask
        ? { status: 'awaiting_answer', question }
        : { status: 'candidate', kind: 'content', transitionId, previewOnly: true };
      const content = ask
        ? question.question
        : 'Preview the [title](#workspace-field=prd%2Ftitle) change.';
      const events =
        turns.length === 3
          ? [
              { type: 'text', content: 'Checking the selected field.' },
              { type: 'done', content: 'Checking the selected field.', turnHash: 'reply-3' },
            ]
          : [
              { ...operation, status: 'started' },
              { ...operation, status: 'completed', result },
              ...(ask ? [] : [{ type: 'proposal_ready', transitionId }]),
              { type: 'text', content },
              { type: 'done', content, turnHash: 'reply-' + turns.length },
            ];
      await route.fulfill({
        contentType: 'text/event-stream',
        body: events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
      });
    });
    await page.route('**/candidates/' + transitionId + '/preview', (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            workspaceRevision,
            compositionRevision: 0,
            canApply: true,
            warnings: [],
            cards: [
              { nodeId: 'title', path: 'prd/title', before: WORKSPACE_PRD.title, after: title },
            ],
          },
        },
      })
    );
    const writes: string[] = [];
    page.on('request', (req) => {
      if (
        req.method() !== 'GET' &&
        /\/(publication|actions|reviews|decisions|commits)$/.test(new URL(req.url()).pathname)
      )
        writes.push(req.url());
    });
    await page.goto(fixture.repoPath + '/branches/main/workspaces?workspaceMode=compose');
    const input = page.getByRole('textbox', { name: 'Workspace instruction' });
    const send = page.getByRole('button', { name: 'Send message' });
    await input.fill('Preview a change for offline viewing.');
    await send.click();
    await page.getByRole('button', { name: 'Title', exact: true }).click();
    await expect(input).toHaveValue('Title');
    await expect(input).toBeFocused();
    expect(turns).toHaveLength(1);
    await input.fill('Title only, preview first.');
    await send.click();
    const card = page.getByRole('region', { name: 'Draft preview' });
    const diff = card.getByRole('button', { name: 'View diff' });
    await expect(card.getByRole('button', { name: 'Apply to Draft' })).toBeEnabled();
    await expect(card).toContainText(title);
    const unsent = 'Keep this follow-up in Chat';
    await input.fill(unsent);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await diff.focus();
      if (width === 390) await diff.click();
      else await diff.press('Enter');
      const panel = page.getByRole('region', { name: 'Proposal preview' });
      await expect(panel).toContainText(WORKSPACE_PRD.title);
      await expect(panel).toContainText(title);
      await expect(page.getByRole('tab', { name: 'Reply details' })).toHaveCount(1);
      await testInfo.attach('preview-' + width, {
        body: await page.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
      await panel.getByRole('button', { name: 'Back to chat' }).click();
      await expect(diff).toBeFocused();
      await expect(input).toHaveValue(unsent);
      await testInfo.attach('chat-' + width, {
        body: await page.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    }
    await page.getByRole('button', { name: 'title', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Structure', selected: true })).toBeVisible();
    const selected = page.getByRole('complementary', { name: 'Structure details' });
    await expect(selected.getByRole('region', { name: 'Current Draft value' })).toContainText(
      WORKSPACE_PRD.title
    );
    expect(turns).toHaveLength(2);
    await selected.getByRole('button', { name: 'Ask AI' }).click();
    await expect(input).toHaveValue(unsent + '\n修改 Content prd/title：');
    await expect(input).toBeFocused();
    expect(turns).toHaveLength(2);
    await input.fill('Only fix typos here, show me first.');
    await send.click();
    await expect(page.getByText('Checking the selected field.', { exact: true })).toBeVisible();
    expect(turns.map((turn) => turn.selected_path)).toEqual([undefined, undefined, 'prd/title']);
    expect(new Set(turns.map((turn) => turn.user_turn_hash))).toHaveProperty('size', 3);
    expect(writes).toEqual([]);
    expect((await readWorkspace(request, fixture)).authoringLedger.compositionRevision).toBe(0);
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
