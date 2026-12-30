import { expect, test } from '../fixtures/test';
import {
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';

test('a person adds, renames, moves and deletes fields in the Details card', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const { projectId } = await createTestProject(request, 'Bakery');
  try {
    await createTestCommitFromTrees(
      request,
      projectId,
      [
        {
          key: 'bakery',
          slots: { owner: 'Ann' },
          children: [
            { key: 'bread', slots: { rye: 5, white: 3.5, spelt: 6 }, children: [] },
            { key: 'hours', slots: { open: '7:00', close: '18:00' }, children: [] },
          ],
        },
      ],
      { branch: 'main', message: 'First prices' }
    );
    await page.goto(`/project/${projectId}?view=structure`);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const details = page.getByRole('complementary', { name: 'Field trace' });
    const act = (name: string) => details.getByRole('button', { name, exact: true });
    const row = (name: string) =>
      page.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) }).first();
    await button('Expand all').click();

    // A click only opens the row. Nothing can be typed before a button is pressed.
    await row('bread').click();
    await expect(details.getByRole('textbox')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('group.png') });
    await expect(act('Add field')).toHaveCount(0);
    await button('Edit').click();
    const bar = page.getByRole('form', { name: 'Save changes' });
    await expect(bar).toContainText('Editing');
    await page.screenshot({ path: testInfo.outputPath('mode.png') });
    await act('Add field').click();
    await details.getByLabel('Name', { exact: true }).fill('rye');
    await expect(details.getByRole('alert')).toContainText('already exists');
    await details.getByLabel('Name', { exact: true }).fill('sourdough');
    await details.getByLabel('Value', { exact: true }).fill('7.5');
    await page.screenshot({ path: testInfo.outputPath('add.png') });
    await act('Add').click();
    await expect(row('sourdough')).toContainText('7.5');

    // The new field opens and can be edited like any other.
    await row('sourdough').click();
    await expect(details.getByRole('region', { name: 'In your draft' })).toContainText('7.5');
    await page.screenshot({ path: testInfo.outputPath('added.png') });
    await details.getByLabel('New value of sourdough').fill('8');
    await expect(row('sourdough')).toContainText('8');

    await row('white').click();
    await act('Move or rename').click();
    await details.getByLabel('New path of white').fill('bread/toast');
    await page.screenshot({ path: testInfo.outputPath('rename.png') });
    await act('Move').click();
    await expect(row('white')).toContainText('toast');

    await row('owner').click();
    await act('Move or rename').click();
    await details.getByLabel('New path of owner').fill('team/owner');
    await act('Move').click();
    await expect(row('owner')).toContainText('Moved');
    await expect(row('owner')).toContainText('Team');

    await row('spelt').click();
    await act('Delete').click();
    await act('Delete').click();
    await expect(act('Put it back')).toBeVisible();

    // The project itself can only take new fields.
    await row('bakery').click();
    await expect(act('Delete')).toHaveCount(0);
    await act('Add field').click();
    await details.getByLabel('Name', { exact: true }).fill('phone');
    await details.getByLabel('Value', { exact: true }).fill('"030 123"');
    await act('Add').click();
    await expect(row('phone')).toContainText('030 123');
    await row('sourdough').click();
    await page.screenshot({ path: testInfo.outputPath('all.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });

    // Leaving keeps everything in the draft, and Edit goes on from there.
    await expect(bar).toContainText('5 changes');
    await bar.getByRole('button', { name: 'Save later' }).click();
    await expect(bar).toHaveCount(0);
    await expect(row('sourdough')).toContainText('8');

    // Overview lists the draft change by change. A click tells the story of one.
    await page.goto(`/project/${projectId}?view=overview`);
    const yours = page.getByRole('region', { name: 'Your draft' });
    await expect(yours.getByRole('button', { expanded: false })).toHaveCount(5);
    await expect(yours).toContainText('Sourdough');
    await page.screenshot({ path: testInfo.outputPath('draft.png') });
    await yours.getByRole('button', { name: /Sourdough/ }).click();
    await expect(yours.getByRole('button', { name: /Sourdough/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await page.screenshot({ path: testInfo.outputPath('draft-open.png'), animations: 'disabled' });
    await yours.getByRole('link', { name: 'Review', exact: true }).click();
    const draft = page.getByRole('main');
    await expect(draft.getByText('1 moved')).toBeVisible();
    await expect(draft.getByText('1 renamed')).toBeVisible();
    await expect(draft.getByText('2 added')).toBeVisible();
    await expect(draft.getByText('1 removed')).toBeVisible();
  } finally {
    await cleanupProject(request, projectId);
  }
});
