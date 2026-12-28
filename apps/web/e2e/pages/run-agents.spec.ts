import {
  cleanupDeployAgent,
  cleanupProject,
  createTestDeployAgent,
  createTestProject,
} from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';
import { isExpectedConsoleError } from '../fixtures/test-data-factory';

test('add and remove an agent in Run, and keep old Deploy links working', async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const { projectId } = await createTestProject(request, `run-agents-${stamp}`);
  const other = await createTestProject(request, `run-agents-other-${stamp}`);
  const ids = [`e2e-a-${stamp}`, `e2e-b-${stamp}`, `e2e-c-${stamp}`];
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isExpectedConsoleError(msg.text())) errors.push(msg.text());
  });
  try {
    await createTestDeployAgent(request, ids[0]!, 'First agent', 'http://localhost:9999', projectId);
    await createTestDeployAgent(
      request,
      ids[2]!,
      'Agent elsewhere',
      'http://localhost:9997',
      other.projectId
    );
    await page.goto(`/deploy?project=${projectId}`);
    await expect(page).toHaveURL(
      (url) => url.pathname.endsWith('/checks') && url.searchParams.get('view') === 'agents'
    );
    const agents = page.getByRole('list', { name: 'Agents' });
    await expect(agents.getByRole('listitem')).toHaveCount(1);
    await expect(agents).toContainText('First agent');
    await expect(page.getByRole('region', { name: 'Runner' })).toContainText(/onnected/);

    await page.getByRole('button', { name: 'Add agent' }).click();
    const form = page.getByRole('form', { name: 'Add agent' });
    await form.getByLabel('Name', { exact: true }).fill('Second agent');
    await form.getByLabel('Agent ID').fill(ids[1]!);
    await form.getByLabel('Endpoint').fill('http://localhost:9998');
    await form.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(agents.getByRole('listitem')).toHaveCount(2);
    await expect(form).toHaveCount(0);

    await agents.getByRole('button', { name: /First agent/ }).click();
    await expect(agents).toContainText('http://localhost:9999');
    await agents.getByRole('button', { name: 'Remove', exact: true }).click();
    await agents.getByRole('button', { name: 'Confirm remove' }).click();
    await expect(agents.getByRole('listitem')).toHaveCount(1);
    await page.reload();
    await expect(agents).toContainText('Second agent');
    await expect(agents).not.toContainText('First agent');

    await page.goto('/deploy');
    await expect(page).toHaveURL(/\/deploy\/compare$/);
    expect(errors).toEqual([]);
  } finally {
    for (const id of ids) await cleanupDeployAgent(request, id).catch(() => {});
    await cleanupProject(request, projectId);
    await cleanupProject(request, other.projectId);
  }
});
