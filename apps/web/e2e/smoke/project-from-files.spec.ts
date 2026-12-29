import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { cleanupProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

test('an empty project starts from a folder and commits its files', async ({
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
  } finally {
    await cleanupProject(request, project.project_id);
  }
});
