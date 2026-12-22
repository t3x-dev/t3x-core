import { randomUUID } from 'node:crypto';
import { deferred } from '../../src/__tests__/hooks/deferred';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';
import { openWorkspaceTool } from '../fixtures/workspace-tools';

for (const variant of [
  'metadata failure',
  'lost receipt and metadata failure',
  'disconnected before delivery',
  'newer Content and metadata failure',
  'overlapping newer Content',
  'access revoked',
]) {
  test(`Structure recovers queued edits with ${variant}`, async ({ page, request }, testInfo) => {
    test.setTimeout(60_000);
    const lostReceipt = variant === 'lost receipt and metadata failure';
    const notDelivered = variant === 'disconnected before delivery';
    const reconnect = lostReceipt || notDelivered;
    const revoked = variant === 'access revoked';
    const external =
      variant === 'newer Content and metadata failure' || variant === 'overlapping newer Content';
    const overlap = variant === 'overlapping newer Content';
    const { projectId } = await createTestProject(request, `Draft refresh ${randomUUID()}`);
    const id = 'draft-refresh';
    const path = `/projects/${projectId}/workspaces/${id}`;
    const endpoint = API_BASE + path;
    const writeGate = deferred<void>();
    const contentGate = deferred<void>();
    const metadataGate = deferred<void>();
    try {
      const seeded = await request.patch(endpoint, {
        data: {
          workspace: {
            id,
            projectId,
            title: 'Draft refresh',
            targetBranch: 'main',
            status: 'draft',
            summary: '',
            updatedAt: new Date().toISOString(),
            baseCommitHash: null,
            sourceBundle: [],
            schemaBindings: [],
            schemaCandidate: { summary: '', fields: [] },
            schemaReview: { verdict: 'ready', summary: '', gaps: [] },
            yopsDraft: { id: 'draft', operations: [] },
            outputTargets: [],
          },
        },
      });
      expect(seeded.ok(), await seeded.text()).toBe(true);
      const repository = await request.get(`${API_BASE}/projects/${projectId}`);
      expect(repository.ok(), await repository.text()).toBe(true);
      const repoPath = (await repository.json()).data.canonical_path;
      await page.goto(`${repoPath}/branches/main/workspaces?workspace=${id}&workspaceMode=compose`);
      await openWorkspaceTool(page, 'Edit Draft');
      const editor = page.getByRole('dialog', { name: 'Edit Workspace Draft' });
      await expect(editor.getByRole('button', { name: 'Add inside root' })).toBeVisible();
      const beforeSave = await request.get(endpoint + '/authoring');
      expect(beforeSave.ok(), await beforeSave.text()).toBe(true);
      const oldContent = await beforeSave.json();
      let readResult: 'current' | 'failed' | 'stale' = 'current';
      let writes = 0;
      // A lost response can trigger a reconciliation read before the user retries.
      // Simulate read failures only after the browser receives a receipt.
      let lookup = false;
      const commands: unknown[] = [];
      const afterReceipt = () => (reconnect ? lookup : writes >= 1);
      let failMetadata = !overlap;
      page.on('request', (req) => {
        if (req.method() === 'POST' && req.url().endsWith(path + '/authoring/actions')) writes++;
      });
      await page.route(
        (url) => url.pathname.endsWith(path + '/authoring'),
        async (route) => {
          const actionId = new URL(route.request().url()).searchParams.get('action_id');
          if (reconnect && actionId && !lookup) {
            expect(commands[0]).toMatchObject({ request_id: actionId });
            lookup = true;
            return route.continue();
          }
          if (afterReceipt() && route.request().method() === 'GET') {
            await contentGate.promise;
            if (readResult === 'failed') {
              await route.fulfill({
                status: 503,
                headers: { 'x-t3x-request-failure': 'upstream' },
                json: {
                  success: false,
                  error: { code: 'UNAVAILABLE', message: 'Content read failed' },
                },
              });
              return;
            }
            if (readResult === 'stale') {
              await route.fulfill({ json: oldContent });
              return;
            }
          }
          await route.continue();
        }
      );
      await page.route(
        (url) => url.pathname.endsWith(path),
        async (route) => {
          if (afterReceipt() && failMetadata && route.request().method() === 'GET') {
            if (revoked) {
              await metadataGate.promise;
              await route.fulfill({
                status: 404,
                json: {
                  success: false,
                  error: { code: 'NOT_FOUND', message: 'Workspace access revoked' },
                },
              });
              return;
            }
            await route.fulfill({
              status: 503,
              headers: { 'x-t3x-request-failure': 'upstream' },
              json: {
                success: false,
                error: { code: 'UNAVAILABLE', message: 'Workspace metadata unavailable' },
              },
            });
          } else await route.continue();
        }
      );
      const receipt = page.waitForResponse(
        (r) =>
          lostReceipt
            ? new URL(r.url()).searchParams.has('action_id')
            : r.request().method() === 'POST' && r.url().endsWith(path + '/authoring/actions')
      );
      await page.route(
        (url) => url.pathname.endsWith(path + '/authoring/actions'),
        async (route) => {
          commands.push(route.request().postDataJSON());
          await writeGate.promise;
          if (notDelivered && writes === 1) return route.abort('failed');
          if (notDelivered && writes === 2) {
            expect(lookup).toBe(true);
            expect(commands[1]).toEqual(commands[0]);
          }
          if (lostReceipt && writes === 1) {
            // Let the server persist A, then lose only its response.
            const persisted = await route.fetch();
            expect(persisted.ok(), await persisted.text()).toBe(true);
            await route.abort('failed');
            return;
          }
          await route.continue();
        }
      );
      for (const [field, value] of [
        ['first', 'published-value'],
        ['second', 'local-value'],
      ]) {
        await editor.getByRole('button', { name: 'Add inside root' }).click();
        await editor.getByLabel('New name').fill(field);
        await editor.getByLabel('What to add').selectOption('field');
        await editor.getByLabel('New value').fill(value);
        await expect(editor.getByText(/Unapplied input/)).toBeVisible();
        await editor.getByRole('button', { name: 'Apply', exact: true }).click();
        await expect(editor.getByLabel('New name')).toHaveCount(0);
        if (field === 'first') await expect.poll(() => writes).toBe(1);
      }
      await editor.getByRole('button', { name: 'Close', exact: true }).click();
      const tools = page.getByRole('navigation', { name: 'Workspace tools' });
      await page.getByRole('tab', { name: 'Changes', exact: true }).click();
      await expect(page.getByText('2 unsaved', { exact: true })).toBeVisible();
      expect(writes).toBe(1);
      writeGate.resolve();
      if (reconnect) {
        const draft = page.getByRole('button', { name: 'Open Draft' });
        await expect(draft).toContainText('Save unconfirmed');
        await page.context().setOffline(true);
        await expect(draft).toContainText('Offline');
        await page.context().setOffline(false);
      }
      const response = await receipt;
      expect(response.ok(), await response.text()).toBe(true);
      const saved = (await response.json()).data;
      if (lostReceipt) {
        expect(lookup).toBe(true);
        expect(saved.selected.action.actionId).toBe((commands[0] as { request_id: string }).request_id);
        expect(writes).toBe(1);
      } else expect(saved.kind).toBe('published');
      await page.getByRole('tab', { name: 'New tab' }).click();
      await tools.getByRole('button', { name: 'Structure' }).click();
      const content = page.getByRole('region', { name: 'Current Draft' });
      await expect(content).toContainText(/save confirmed/i);
      await expect(content).toContainText(/1 ungrouped local change/i);
      await expect(content.getByRole('button', { name: /Select content/ })).toHaveCount(0);
      if (revoked) {
        metadataGate.resolve();
        await expect(content.getByRole('alert')).toHaveText('Workspace access revoked');
        const lateResponse = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname.endsWith(path + '/authoring') &&
            !new URL(response.url()).search &&
            response.request().method() === 'GET'
        );
        contentGate.resolve();
        const late = await lateResponse;
        expect(late.status()).toBe(200);
        expect((await late.json()).data.current.first).toBe('published-value');
        // Let the browser consume the real response and render before inspecting the cleared tree.
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        );
        await expect(content.getByRole('alert')).toHaveText('Workspace access revoked');
        await expect(content).toContainText('Current Draft is unavailable.');
        await expect(content).not.toContainText('published-value');
        await expect(content).not.toContainText('local-value');
        await expect(content.getByRole('button', { name: /Select content/ })).toHaveCount(0);
        expect(writes).toBe(1);
        return;
      }
      await page.screenshot({
        path: testInfo.outputPath('structure-waiting.png'),
        animations: 'disabled',
      });
      await openWorkspaceTool(page, 'Review');
      const guard = page.getByRole('dialog', { name: 'Unsaved Content changes' });
      await expect(guard).toBeVisible();
      await guard.getByRole('button', { name: 'Keep editing' }).click();
      await openWorkspaceTool(page, 'Structure');
      await content.getByRole('button', { name: 'Schema', exact: true }).click();
      await expect(content.getByRole('heading', { name: 'Current binding' })).toBeVisible();
      await content.getByRole('button', { name: 'Content', exact: true }).click();
      if (external) {
        const other = await request.post(endpoint + '/authoring/actions', {
          data: {
            request_id: randomUUID(),
            expected_ref_head: null,
            expected_workspace_revision: saved.workspaceRevision,
            expected_revision: saved.compositionRevision,
            operations: [{ set: { path: overlap ? 'second' : 'external', value: 'newer-value' } }],
            reason: 'Independent change',
          },
        });
        expect(other.ok(), await other.text()).toBe(true);
      }
      contentGate.resolve();
      if (failMetadata) await expect(content).toContainText('Workspace metadata unavailable');
      if (external) {
        await expect(content.getByRole('button', { name: 'Load latest' })).toBeVisible();
        // Before loading, the remote value is visible only in the comparison.
        if (overlap) {
          await expect(content.getByRole('region', { name: 'Compare local edits' }))
            .toContainText('newer-value');
        }
        await expect(content.getByText('newer-value')).toHaveCount(overlap ? 1 : 0);
      } else {
        await expect(content.getByText('published-value', { exact: true })).toBeVisible();
        await expect(content.getByText('local-value', { exact: true })).toBeVisible();
      }
      failMetadata = false;
      if (variant === 'metadata failure') {
        const retry = content.getByRole('button', { name: 'Retry refresh' });
        readResult = 'failed';
        await retry.click();
        await expect(content).toContainText('Content read failed');
        readResult = 'stale';
        await retry.click();
        await expect(content).toContainText('older than the confirmed save');
        expect(writes).toBe(1);
        readResult = 'current';
      }
      const confirmed = overlap ? null : page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().endsWith(path + '/authoring/actions')
      );
      await content
        .getByRole('button', { name: external ? 'Load latest' : 'Retry refresh' })
        .click();
      await expect(content).not.toContainText('Workspace metadata unavailable');
      if (overlap) {
        const comparison = content.getByRole('region', { name: 'Compare local edits' });
        await expect(comparison).toContainText('newer-value');
        await expect(comparison).toContainText('local-value');
        await expect(content.getByRole('alert')).toContainText('The branch changed at second');
        await expect(content).toContainText(/1 ungrouped local change/i);
      } else {
        const secondSave = await confirmed!;
        expect(secondSave.ok(), await secondSave.text()).toBe(true);
        expect((await secondSave.json()).data.kind).toBe('published');
        expect(writes).toBe(notDelivered ? 3 : 2);
        const finalDraft = await request.get(endpoint + '/authoring');
        expect(finalDraft.ok(), await finalDraft.text()).toBe(true);
        const finalView = (await finalDraft.json()).data;
        expect(finalView.basis.refHead).toBe(oldContent.data.basis.refHead);
        expect(finalView.compositionRevision).toBe(
          oldContent.data.compositionRevision + (external ? 3 : 2)
        );
        expect(finalView.current).toEqual({
          first: 'published-value',
          second: 'local-value',
          ...(external ? { external: 'newer-value' } : {}),
        });
        await expect(content).not.toContainText(/ungrouped local change/i);
        await expect(page.getByRole('button', { name: 'Open Draft' })).toContainText('Saved');
        await expect(content.getByText('published-value', { exact: true })).toBeVisible();
        await expect(content.getByText('local-value', { exact: true })).toBeVisible();
        if (external) await expect(content.getByText('newer-value', { exact: true })).toBeVisible();
      }
      await page.screenshot({
        path: testInfo.outputPath('structure-recovered.png'),
        animations: 'disabled',
      });
      if (overlap) {
        const current = (await (await request.get(endpoint + '/authoring')).json()).data.current;
        expect(current).toEqual({ first: 'published-value', second: 'newer-value' });
        expect(writes).toBe(1);
      }
    } finally {
      writeGate.resolve();
      metadataGate.resolve();
      contentGate.resolve();
      await cleanupProject(request, projectId);
    }
  });
}
