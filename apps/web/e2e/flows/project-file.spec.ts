import {
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import { PROMPT_DIFF_DEMO } from '../fixtures/open-source-demo-datasets';
import { expect, test } from '../fixtures/test';

const note = (key: string) => [
  ...PROMPT_DIFF_DEMO.base,
  { key, slots: { text: `Written as ${key}` }, children: [] },
];

test('a project moves as one file, and newer versions come back without replacing any', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(60_000);
  const name = `Trip to Japan ${Date.now() % 1000}`;
  const { projectId } = await createTestProject(request, name);
  let copyId: string | undefined;
  const commit = (id: string, key: string) =>
    createTestCommitFromTrees(request, id, note(key), { branch: 'main', message: key });
  const settings = page.getByRole('region', { name: 'Move or copy', exact: true });
  const download = async (id: string, file: string) => {
    await page.goto(`/project/${id}/settings#export`);
    const pending = page.waitForEvent('download');
    await settings.getByRole('button', { name: 'Download project file' }).click();
    const saved = testInfo.outputPath(file);
    await (await pending).saveAs(saved);
    return saved;
  };
  try {
    await commit(projectId, 'first');
    const file = await download(projectId, `${name} copy.t3x`);

    await page.goto('/t3x-dev/new');
    await page.getByLabel('Choose a T3X file').setInputFiles(file);
    await expect(page.getByText('Everything in the file')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create project' })).toBeEnabled();
    await expect(page.getByText('You can change it later.')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('new-from-file.png') });
    const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/import/project'));
    await page.getByRole('button', { name: 'Create project' }).click();
    copyId = (await (await created).json()).data.project_id as string;
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByText('Loading committed State…')).toHaveCount(0);
    await expect(page.getByText('Read-only access')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('imported.png') });

    // The copy goes on alone: its new version comes straight into the first project.
    await commit(copyId, 'second');
    const newer = await download(copyId, 'newer.t3x');
    await page.goto(`/project/${projectId}/settings#export`);
    const choose = settings.getByLabel('Choose a file with newer versions');
    await choose.setInputFiles(newer);
    await expect(settings.getByText('Added 1 version.')).toBeVisible();
    await choose.setInputFiles(newer);
    await expect(settings.getByText(/^Nothing new\./)).toBeVisible();

    // Both go on: the version waits on a branch of its own.
    await commit(projectId, 'here');
    await commit(copyId, 'there');
    const both = await download(copyId, 'both.t3x');
    await page.goto(`/project/${projectId}/settings#export`);
    await choose.setInputFiles(both);
    await expect(
      settings.getByText('Both copies of main have new versions. The ones from the file are on the branch main-imported.')
    ).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('both-moved-on.png') });
    await settings.getByRole('link', { name: /^Open a pull request/ }).click();
    await expect(page).toHaveURL(/pull-requests|reviews/);
  } finally {
    if (copyId) await cleanupProject(request, copyId);
    await cleanupProject(request, projectId);
  }
});
