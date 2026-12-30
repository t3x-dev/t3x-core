import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';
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
    await expect(button('New')).toBeVisible();
    await page.getByLabel('Folder', { exact: true }).setInputFiles(folder);
    await button('Add to Draft').click();
    const draft = page.getByRole('region', { name: 'Your draft' });
    await expect(draft).toContainText('1 change not committed yet');
    await expect(draft.getByRole('listitem').first()).toContainText('workflow.yaml');
    const review = draft.getByRole('link', { name: 'Review' });
    const colors = await review.evaluate((element) => {
      const { color, backgroundColor } = getComputedStyle(element);
      return [color, backgroundColor];
    });
    expect(colors[0]).not.toBe(colors[1]);
    await review.click();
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

    await state.getByRole('button', { name: 'Actions for workflow.yaml' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Download' }).click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe('workflow.yaml');
    expect(await readFile(await saved.path(), 'utf8')).toBe('checks:\n  - tests\n');

    // More files come later. A file dropped on a folder goes into it at once.
    await page.goto(`${project.canonical_path}?view=overview`);
    const drop = (target: Locator, type: 'dragover' | 'drop', name: string, text: string) =>
      target.evaluate(
        (element, [type, name, text]) => {
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(new File([text], name));
          element.dispatchEvent(
            new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })
          );
        },
        [type, name, text] as const
      );
    const row = state.getByRole('button', { name: /^app\// });
    await drop(row, 'dragover', 'worker.yaml', 'queue: mail\n');
    await expect(page.getByText('Drop into app')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('drop.png'), animations: 'disabled' });
    await drop(row, 'drop', 'worker.yaml', 'queue: mail\n');
    await expect(draft.getByRole('button', { expanded: false })).toHaveText([/worker\.yaml$/]);

    // A new file, written here.
    await button('New').click();
    await page.getByRole('menuitem', { name: 'New file' }).click();
    await page.getByLabel('Name', { exact: true }).fill('prices/bread');
    await page.getByLabel('Content', { exact: true }).fill('rye: 5.80\n');
    await page.screenshot({ path: testInfo.outputPath('new-file.png'), animations: 'disabled' });
    await button('Add to draft').click();
    await expect(draft.getByRole('button', { expanded: false })).toHaveCount(2);
    await expect(draft).toContainText('bread.yaml');

    // The whole folder again. Values that would be replaced are shown first.
    await writeFile(`${folder}/app/web.yaml`, 'port: 90\n');
    await page.getByLabel('Folder', { exact: true }).setInputFiles(folder);
    const listed = page.getByRole('list', { name: 'Files to add' });
    await expect(listed.getByRole('listitem')).toHaveText(['app/web.yaml1 value changed']);
    await page.screenshot({ path: testInfo.outputPath('more-files.png'), animations: 'disabled' });
    await button('Add to Draft').click();
    await expect(draft.getByRole('button', { expanded: false })).toHaveCount(3);
    await expect(draft.getByRole('listitem').filter({ hasText: 'web.yaml' })).toContainText('90');
    await page.screenshot({ path: testInfo.outputPath('draft.png'), animations: 'disabled' });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: testInfo.outputPath('phone.png'), animations: 'disabled' });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 900 });
    await draft.getByRole('link', { name: 'Review' }).click();
    await button('Review').click();
    await button('Commit').click();
    await expect(button('Commit')).toHaveCount(0);
    await page.goto(`${project.canonical_path}?view=overview`);
    await expect(state.getByRole('button', { name: /^worker\.yaml/ })).toContainText(/\d+ fields?/);
    await expect(state.getByRole('button', { name: /^bread\.yaml/ })).toContainText(/\d+ fields?/);
    await expect(draft).toHaveCount(0);
    await page.goto(`${project.canonical_path}?view=structure`);
    await expect(page.getByText('worker.yaml').first()).toBeVisible();

    // A new path moves or renames a file. The list shows where it goes.
    const details = page.getByRole('complementary', { name: 'Field trace' });
    const line = (name: string) => page.getByRole('treeitem').filter({ hasText: name }).first();
    await line('worker.yaml').click();
    await button('Edit').click();
    await details.getByRole('button', { name: 'Move or rename' }).click();
    const place = details.getByLabel('New path of worker.yaml');
    await expect(place).toHaveValue('app/worker.yaml');
    await place.fill('app/web.yaml');
    await expect(details.getByRole('alert')).toContainText('already exists');
    await place.fill('jobs/mail.yaml');
    await page.screenshot({ path: testInfo.outputPath('move.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await place.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('move-phone.png'), animations: 'disabled' });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await details.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(line('worker.yaml')).toContainText('Jobs › mail.yaml');
    await expect(details.getByRole('region', { name: 'In your draft' })).toContainText(
      /App › worker\.yaml.*Jobs › mail\.yaml/
    );
    await page.screenshot({ path: testInfo.outputPath('moved.png'), animations: 'disabled' });

    // A deleted file stays in the list until the commit, and can come back.
    const remove = async () => {
      await line('bread.yaml').click();
      await details.getByRole('button', { name: 'Delete', exact: true }).click();
      await details.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(details.getByRole('button', { name: 'Put it back' })).toBeVisible();
    };
    await remove();
    await page.screenshot({ path: testInfo.outputPath('deleted.png'), animations: 'disabled' });
    await details.getByRole('button', { name: 'Put it back' }).click();
    await details.getByRole('button', { name: 'Put back', exact: true }).click();
    await expect(details.getByRole('button', { name: 'Move or rename' })).toBeVisible();
    await remove();
    await details.getByRole('link', { name: 'Review', exact: true }).click();
    await button('Review').click();
    await page.screenshot({ path: testInfo.outputPath('review.png'), animations: 'disabled' });
    await button('Commit').click();
    await expect(button('Commit')).toHaveCount(0);
    await page.goto(`${project.canonical_path}?view=overview`);
    await expect(state.getByRole('button', { name: /^mail\.yaml/ })).toContainText(/\d+ fields?/);
    await expect(state.getByRole('button', { name: /^(worker|bread)\.yaml/ })).toHaveCount(0);
  } finally {
    await cleanupProject(request, project.project_id);
  }
});

test('a project from a template takes files from State', async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const folder = testInfo.outputPath('extra');
  await mkdir(`${folder}/team`, { recursive: true });
  await writeFile(`${folder}/team/people.yaml`, 'lead: Ann\n');
  const picks = await (await request.get(`${API}/public/explore/picks`)).json();
  const { identity, release } = picks.data.items.find(
    (pick: { item: { identity?: { canonicalName: string } } }) =>
      pick.item.identity?.canonicalName === 't3x/trip-plan'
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
    await expect(button('New')).toBeVisible();
    // A file that breaks the schema of the project is named before it is added.
    await page.getByLabel('Files', { exact: true }).setInputFiles({
      name: 'budget.yaml',
      mimeType: 'text/yaml',
      buffer: Buffer.from('currency: yen\nlimit: 2000\n'),
    });
    const notes = page.getByRole('list', { name: 'Files to add' });
    await expect(notes).toContainText('This cannot be saved yet.');
    await page.screenshot({ path: testInfo.outputPath('misfit.png'), animations: 'disabled' });
    await button('Cancel').click();
    await expect(notes).toHaveCount(0);

    // A committed file opens to type in, and says when a value breaks the schema.
    const state = page.getByRole('region', { name: 'Committed State' });
    await page.screenshot({ path: testInfo.outputPath('files.png'), animations: 'disabled' });
    await state.getByRole('button', { name: 'Actions for budget.yaml' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    // It opens in the Details card of Structure, as text. Every list stays in view.
    const details = page.getByRole('complementary', { name: 'Field trace' });
    const text = details.getByLabel('New value of budget.yaml');
    await expect(text).toHaveValue(/limit: \d+/);
    await page.screenshot({ path: testInfo.outputPath('edit-file.png'), animations: 'disabled' });
    const bar = page.getByRole('form', { name: 'Save changes' });
    await bar.getByRole('button', { name: 'Close' }).click();
    await expect(text).toHaveCount(0);

    // Edit opens the whole page for changes. Then a value only has to be picked.
    const row = (name: string) => page.getByRole('treeitem', { name: new RegExp(`^\\W*${name}\\b`) });
    await row('currency').click();
    await expect(details.getByRole('textbox')).toHaveCount(0);
    await button('Edit').click();
    const currency = details.getByLabel('New value of currency');
    await currency.fill('yen');
    await expect(details.getByText(/This cannot be saved yet/)).toBeVisible();
    await currency.fill('JPY');
    await expect(details.getByText(/This cannot be saved yet/)).toHaveCount(0);
    await expect(details.getByText('Adding to your draft…')).toHaveCount(0);
    await expect(row('currency')).toContainText('JPY');
    await page.screenshot({ path: testInfo.outputPath('edit.png'), animations: 'disabled' });

    // Going to another value saves the last change first.
    await currency.fill('EUR');
    await row('limit').click();
    await expect(row('currency')).toContainText('EUR');
    await expect(row('limit')).not.toContainText('EUR');
    await row('currency').click();
    await expect(details.getByRole('region', { name: 'In your draft' })).toContainText('EUR');
    await expect(bar).toContainText('1 change');
    await page.screenshot({ path: testInfo.outputPath('edited.png'), animations: 'disabled' });
    // The root still holds everything, so nothing says that it is gone.
    await page.getByRole('treeitem').first().click();
    await expect(details.getByRole('heading', { name: 'trip_plan' })).toBeVisible();
    await expect(details.getByRole('region', { name: 'In your draft' })).toHaveCount(0);
    await page.goto(`${project.canonical_path}?view=overview`);

    // A new folder keeps its name and needs no other question.
    await page.getByLabel('Folder', { exact: true }).setInputFiles(folder);
    const draft = page.getByRole('region', { name: 'Your draft' });
    await expect(draft.getByRole('listitem')).toContainText(['EUR', 'Ann']);
    await draft.getByRole('link', { name: 'Review' }).click();
    await button('Review').click();
    await expect(page.getByText('Checks', { exact: true })).toBeVisible();
    const decided = page.waitForResponse((response) =>
      response.url().endsWith('/transition/decide')
    );
    await button('Commit').click();
    expect((await decided).ok()).toBe(true);
    await page.goto(`${project.canonical_path}?view=overview`);
    await expect(state.getByRole('button', { name: /^budget\.yaml/ })).toContainText(/\d+ fields?/);
    await expect(state.getByRole('button', { name: /^extra\// })).toBeVisible();
    await expect(state.getByRole('button', { name: /^people\.yaml/ })).toContainText(/\d+ fields?/);

    // A moved file is one move in the draft and in the review, and keeps its history.
    await page.goto(`${project.canonical_path}?view=structure`);
    await button('Expand all').click();
    await page.getByRole('treeitem').filter({ hasText: 'people.yaml' }).first().click();
    await button('Edit').click();
    await details.getByRole('button', { name: 'Move or rename' }).click();
    await details.getByLabel('New path of people.yaml').fill('team/people.yaml');
    await details.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(details.getByRole('region', { name: 'In your draft' })).toContainText(
      /Moved.*Extra › Team.*Team/
    );
    await page.goto(`${project.canonical_path}?view=overview`);
    await expect(draft.getByRole('button', { name: /people\.yaml/ })).toHaveCount(1);
    await expect(draft.getByRole('listitem').first()).toContainText('Moved');
    await draft.getByRole('link', { name: 'Review' }).click();
    await button('Review').click();
    await page.screenshot({ path: testInfo.outputPath('template-move.png'), fullPage: true });
    await button('Commit').click();
    await expect(button('Commit')).toHaveCount(0);
    const commits = await (
      await request.get(`${API}/projects/${project.project_id}/commits`)
    ).json();
    expect(JSON.stringify(commits)).toContain(
      '{"from":"trip_plan/extra/team/people.yaml","to":"trip_plan/team/people.yaml"}'
    );
    await page.goto(`${project.canonical_path}?view=structure`);
    await button('Expand all').click();
    await page.getByRole('treeitem').filter({ hasText: 'people.yaml' }).first().click();
    await page.screenshot({ path: testInfo.outputPath('template-moved.png'), fullPage: true });

    // A field of a file can be added and renamed by hand, and reaches the commit.
    const act = (name: string) => details.getByRole('button', { name, exact: true });
    const count = async () =>
      (await (await request.get(`${API}/projects/${project.project_id}/commits`)).json()).data
        .commits.length;
    const before = await count();
    await button('Edit').click();
    await act('Add field').click();
    await details.getByLabel('Name', { exact: true }).fill('cook');
    await details.getByLabel('Value', { exact: true }).fill('Bo');
    await act('Add').click();
    await expect(row('cook')).toContainText('Bo');
    await row('lead').click();
    await act('Move or rename').click();
    await details.getByLabel('New path of lead').fill('team/people.yaml/driver');
    await act('Move').click();
    await expect(row('lead')).toContainText('driver');
    // Another file, and a value that breaks a rule. Nothing is committed along the way.
    await row('currency').click();
    await details.getByLabel('New value of currency').fill('yen');
    await expect(bar).toContainText('3 changes');
    await bar.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(bar.getByRole('alert')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('save-refused.png') });
    expect(await count()).toBe(before);
    // Pressing Save right after typing takes the last change along, in one commit.
    await details.getByLabel('New value of currency').fill('CHF');
    await bar.getByLabel('Title of this save').fill('New crew and Swiss francs');
    await expect(row('currency')).toContainText('CHF');
    await expect(row('currency').getByRole('img', { name: 'Updated' })).toHaveText('~');
    await expect(bar.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('save-bar.png') });
    await details.getByLabel('New value of currency').fill('NOK');
    await bar.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(bar).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'New crew and Swiss francs' }).first()
    ).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('saved.png') });
    expect(await count()).toBe(before + 1);
    await expect(row('currency')).toContainText('NOK');
    await expect(row('driver')).toContainText('Ann');
    await expect(row('cook')).toContainText('Bo');
    await expect(row('lead')).toHaveCount(0);
    // One name for the person, and one count of fields, on both views of this version.
    await expect(page.getByText('Committed by you')).toBeVisible();
    await expect(page.getByText('local-user')).toHaveCount(0);
    const fields = await page.getByText(/^\d+ fields$/).first().textContent();
    await page.getByRole('tab', { name: 'Overview', exact: true }).click();
    await expect(page.getByRole('definition').first()).toHaveText(fields!.replace(' fields', ''));
    await page.screenshot({ path: testInfo.outputPath('overview.png') });
  } finally {
    await cleanupProject(request, project.project_id);
  }
});
