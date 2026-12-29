import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { API_ORIGIN, cleanupProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

const API = `${API_ORIGIN}/api/v1`;

test('an empty project starts from a folder, waits for a decision and commits its files', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const folder = testInfo.outputPath('shop');
  await mkdir(`${folder}/app`, { recursive: true });
  await writeFile(`${folder}/README.md`, '# Corner shop\n');
  await writeFile(`${folder}/workflow.yaml`, 'checks:\n  - tests\n');
  await writeFile(`${folder}/app/web.yaml`, 'port: 80\n');
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  await page.goto(`/${process.env.T3X_E2E_NAMESPACE ?? 't3x-dev'}/new`);
  await page
    .getByLabel('Project name', { exact: true })
    .fill(`from-files-${randomUUID().slice(0, 8)}`);
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/projects') && response.request().method() === 'POST'
  );
  await button('Create project').click();
  const project = (await (await created).json()).data;
  try {
    await button('Add files').click();
    await page.getByLabel('Folder', { exact: true }).setInputFiles(folder);
    await button('Add to Draft').click();
    await button('Review').click();
    await expect(button('Commit')).toBeVisible();

    // What waits for a decision is the first thing on the list of repositories.
    const owner = new URL(page.url()).pathname.split('/')[1];
    await page.goto(`/${owner}`);
    const waiting = page.getByRole('region', { name: 'Waiting for your decision' });
    await expect(waiting.getByRole('link', { name: project.name })).toContainText('Needs decision');
    await page.screenshot({ path: testInfo.outputPath('waiting.png'), animations: 'disabled' });
    await waiting.getByRole('link', { name: project.name }).click();
    const decided = page.waitForResponse((response) =>
      response.url().endsWith('/transition/decide')
    );
    await button('Commit').click();
    expect((await decided).ok()).toBe(true);

    await page.goto(`${project.canonical_path}?view=overview`);
    const state = page.getByRole('region', { name: 'Committed State' });
    await expect(state.getByRole('button', { name: /^workflow\.yaml/ })).toBeVisible();
    await expect(state.getByRole('button', { name: /^app\// })).toBeVisible();
    await expect(state.getByText('files/')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Corner shop' })).toBeVisible();

    await state.getByRole('button', { name: /^workflow\.yaml/ }).click();
    const download = page.waitForEvent('download');
    await state.getByRole('button', { name: 'Download workflow.yaml' }).click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe('workflow.yaml');
    expect(await readFile(await saved.path(), 'utf8')).toBe('checks:\n  - tests\n');

    // The same button brings more files later. Only what is new or different becomes a change.
    await writeFile(`${folder}/app/web.yaml`, 'port: 90\n');
    await writeFile(`${folder}/app/worker.yaml`, 'queue: mail\n');
    await page.goto(`${project.canonical_path}?view=overview`);
    await button('Add files').click();
    await page.getByLabel('Folder', { exact: true }).setInputFiles(folder);
    const listed = page.getByRole('list', { name: 'Files to add' });
    await expect(listed.getByRole('listitem')).toHaveText([
      'app/web.yaml1 value changed',
      'app/worker.yamlNew',
    ]);
    await page.screenshot({ path: testInfo.outputPath('more-files.png'), animations: 'disabled' });
    await button('Add to Draft').click();
    await button('Review').click();
    await button('Commit').click();
    await expect(button('Commit')).toHaveCount(0);
    await page.goto(`${project.canonical_path}?view=structure`);
    await expect(page.getByText('worker.yaml').first()).toBeVisible();
  } finally {
    await cleanupProject(request, project.project_id);
  }
});

test('a project from a template takes files from State', async ({ page, request }, testInfo) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const folder = testInfo.outputPath('extra');
  await mkdir(`${folder}/team`, { recursive: true });
  await writeFile(`${folder}/team/people.yaml`, 'lead: Ann\n');
  const picks = await (await request.get(`${API}/public/explore/picks`)).json();
  const { identity, release } = picks.data.items.find(
    (pick: { item: { identity?: { canonicalName: string } } }) =>
      pick.item.identity?.canonicalName === 't3x/care-checklist'
  ).item;
  const created = await request.post(`${API}/projects`, {
    data: {
      name: `template-files-${randomUUID().slice(0, 8)}`,
      template: {
        name: identity.canonicalName,
        version: release.version,
        hash: release.hash,
        with_content: true,
      },
    },
  });
  expect(created.status()).toBe(201);
  const project = (await created.json()).data;
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  try {
    await page.goto(`${project.canonical_path}?view=overview`);
    await button('Add files').click();
    await page.getByLabel('Folder', { exact: true }).setInputFiles(folder);
    await expect(page.getByText('team/people.yaml', { exact: true })).toBeVisible();
    await button('Add to Draft').click();
    await button('Review').click();
    await expect(page.getByText('Checks', { exact: true })).toBeVisible();
    const decided = page.waitForResponse((response) =>
      response.url().endsWith('/transition/decide')
    );
    await button('Commit').click();
    expect((await decided).ok()).toBe(true);
    await page.goto(`${project.canonical_path}?view=overview`);
    const state = page.getByRole('region', { name: 'Committed State' });
    await expect(state.getByRole('button', { name: /^team\// })).toBeVisible();
  } finally {
    await cleanupProject(request, project.project_id);
  }
});
