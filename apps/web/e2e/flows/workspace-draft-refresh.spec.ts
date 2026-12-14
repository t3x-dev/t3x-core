import { randomUUID } from 'node:crypto';
import { deferred } from '../../src/__tests__/hooks/deferred';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

for (const variant of [
  'metadata failure',
  'newer Content and metadata failure',
  'overlapping newer Content',
  'access revoked',
]) {
  test(`Structure recovers a partial save with ${variant}`, async ({ page, request }, testInfo) => {
    test.setTimeout(60_000);
    const revoked = variant === 'access revoked';
    const external =
      variant === 'newer Content and metadata failure' || variant === 'overlapping newer Content';
    const overlap = variant === 'overlapping newer Content';
    const { projectId } = await createTestProject(request, `Draft refresh ${randomUUID()}`);
    const id = 'draft-refresh';
    const path = `/projects/${projectId}/workspaces/${id}`;
    const endpoint = API_BASE + path;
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
      await page.getByRole('button', { name: 'Advanced tools' }).click();
      await page.getByRole('menuitem', { name: 'Edit Draft' }).click();
      const editor = page.getByRole('dialog', { name: 'Edit Workspace Draft' });
      for (const [field, value] of [
        ['first', 'published-value'],
        ['second', 'local-value'],
      ]) {
        await editor.getByRole('button', { name: 'Add inside root' }).click();
        await editor.getByLabel('New name').fill(field);
        await editor.getByLabel('What to add').selectOption('field');
        await editor.getByLabel('New value').fill(value);
        await editor.getByRole('button', { name: 'Apply', exact: true }).click();
        await expect(editor.getByLabel('New name')).toHaveCount(0);
      }
      await editor.getByRole('button', { name: 'Close', exact: true }).click();
      const tools = page.getByRole('navigation', { name: 'Workspace tools' });
      await page.getByRole('tab', { name: 'Changes', exact: true }).click();
      await page.getByRole('checkbox', { name: /Include Second in the next P/i }).uncheck();
      const beforeSave = await request.get(endpoint + '/authoring');
      expect(beforeSave.ok(), await beforeSave.text()).toBe(true);
      const oldContent = await beforeSave.json();
      let readResult: 'current' | 'failed' | 'stale' = 'current';
      let writes = 0;
      let failMetadata = !overlap;
      page.on('request', (req) => {
        if (req.method() === 'POST' && req.url().endsWith(path + '/authoring/actions')) writes++;
      });
      await page.route(
        (url) => url.pathname.endsWith(path + '/authoring'),
        async (route) => {
          if (writes && route.request().method() === 'GET') {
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
          if (writes && failMetadata && route.request().method() === 'GET') {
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
        (r) => r.request().method() === 'POST' && r.url().endsWith(path + '/authoring/actions')
      );
      await page.getByRole('button', { name: 'Save selected as P (1)' }).click();
      const response = await receipt;
      expect(response.ok(), await response.text()).toBe(true);
      const saved = (await response.json()).data;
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
      await page.getByRole('tab', { name: 'Draft preview', exact: true }).click();
      const guard = page.getByRole('dialog', { name: 'Unsaved Content changes' });
      await expect(guard).toBeVisible();
      await guard.getByRole('button', { name: 'Keep editing' }).click();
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
        await expect(content.getByText('newer-value')).toHaveCount(0);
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
      await content
        .getByRole('button', { name: external ? 'Load latest' : 'Retry refresh' })
        .click();
      await expect(content).not.toContainText('Workspace metadata unavailable');
      if (overlap) {
        await expect(content.getByRole('alert')).toContainText('The branch changed at second');
        await expect(content).toContainText(/1 ungrouped local change/i);
      } else {
        if (external) await expect(content.getByText('newer-value', { exact: true })).toBeVisible();
        await expect(content.getByText('published-value', { exact: true })).toHaveCount(1);
        await expect(content.getByText('local-value', { exact: true })).toHaveCount(1);
      }
      await page.screenshot({
        path: testInfo.outputPath('structure-recovered.png'),
        animations: 'disabled',
      });
      const readBack = await request.get(endpoint + '/authoring');
      expect(readBack.ok(), await readBack.text()).toBe(true);
      const current = (await readBack.json()).data.current;
      expect(current.first).toBe('published-value');
      if (overlap) expect(current.second).toBe('newer-value');
      else expect(current).not.toHaveProperty('second');
      expect(writes).toBe(1);
      await page.getByRole('tab', { name: 'Changes', exact: true }).click();
      await page.getByRole('checkbox', { name: /Include Second in the next P/i }).check();
      const saveRemaining = page.getByRole('button', { name: 'Save selected as P (1)' });
      if (overlap) {
        await saveRemaining.click();
        await expect(page.getByText(/Your ungrouped edits are preserved/).first()).toBeVisible();
        expect(writes).toBe(1);
      } else {
        const confirmed = page.waitForResponse(
          (r) => r.request().method() === 'POST' && r.url().endsWith(path + '/authoring/actions')
        );
        await saveRemaining.click();
        const secondSave = await confirmed;
        expect(secondSave.ok(), await secondSave.text()).toBe(true);
        expect((await secondSave.json()).data.kind).toBe('published');
        expect(writes).toBe(2);
        const finalDraft = await request.get(endpoint + '/authoring');
        expect(finalDraft.ok(), await finalDraft.text()).toBe(true);
        expect((await finalDraft.json()).data.current).toEqual({
          first: 'published-value',
          second: 'local-value',
          ...(external ? { external: 'newer-value' } : {}),
        });
      }
    } finally {
      metadataGate.resolve();
      contentGate.resolve();
      await cleanupProject(request, projectId);
    }
  });
}
