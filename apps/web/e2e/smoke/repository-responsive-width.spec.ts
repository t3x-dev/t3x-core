import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';

async function bounds(locator: Locator) {
  await expect(locator).toBeVisible();
  return locator.evaluate((element) => {
    const { left, width } = element.getBoundingClientRect();
    return { left, width };
  });
}

async function expectCentered(
  region: Locator,
  pane: { left: number; width: number },
  width: number
) {
  const box = await bounds(region);
  expect(box.width).toBeCloseTo(width, 0);
  expect(box.left).toBeCloseTo(pane.left + (pane.width - width) / 2, 0);
}

async function expectStateLayout(page: Page, expectedWidth: number) {
  const scroll = page.getByTestId('state-page-scroll');
  const pane = await bounds(scroll);
  for (const region of [
    page.getByRole('tablist', { name: 'State views' }).locator('..'),
    page.getByRole('tabpanel', { name: /^(Overview|Structure)$/ }),
    page.getByTestId('state-page-footer').locator(':scope > div'),
  ]) {
    await expectCentered(region, pane, expectedWidth);
  }
  expect(await scroll.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
}

for (const designVariant of ['design1', 'design2', 'design3']) {
  test(`${designVariant} aligns repository pages and lets the Schema editor grow`, async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await page.addInitScript((design) => {
      localStorage.setItem(
        't3x-settings',
        JSON.stringify({ state: { designVariant: design }, version: 0 })
      );
    }, designVariant);

    const { projectId } = await createTestProject(request);
    try {
      await createTestCommitFromTrees(request, projectId, [
        { key: 'product', slots: { title: 'Brief' }, children: [] },
      ]);
      const repository = await request.get(`${API_BASE}/projects/${projectId}`);
      expect(repository.ok()).toBe(true);
      const path = (await repository.json()).data.canonical_path;
      const desktop = { width: 1632, height: 900 };
      const wide = { width: 2589, height: 900 };
      const mobile = { width: 390, height: 844 };
      const readme = page.getByRole('region', { name: 'Repository information' });
      const navigation = page.getByRole('navigation', { name: 'Project views' });
      await page.setViewportSize(desktop);
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-design', designVariant);
      await expect(page.getByRole('region', { name: 'Current version' })).toBeVisible();
      await expectStateLayout(page, 1220);
      const initialReadme = await bounds(readme);
      await page.setViewportSize(wide);
      await expectStateLayout(page, 1220);
      expect((await bounds(readme)).width).toBeCloseTo(initialReadme.width, 0);
      const navRight =
        designVariant === 'design2'
          ? await navigation.evaluate((el) => el.getBoundingClientRect().right)
          : 0;
      expect((await bounds(page.getByTestId('state-page-scroll'))).left).toBeCloseTo(navRight, 0);
      const compact = { width: 960, height: 900 };
      await page.setViewportSize(compact);
      await expectStateLayout(page, compact.width - 2 * 24);
      await page.setViewportSize(mobile);
      await expectStateLayout(page, mobile.width - 2 * 16);
      await expect(readme).toBeVisible();
      expect((await bounds(readme)).width).toBeCloseTo(mobile.width - 2 * 16, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(mobile.width);
      await page.setViewportSize(desktop);
      await expectStateLayout(page, 1220);
      expect((await bounds(readme)).width).toBeCloseTo(initialReadme.width, 0);
      await page.getByRole('tab', { name: 'Structure', exact: true }).click();
      await expect(
        page.getByRole('region', { name: 'State structure', exact: true })
      ).toBeVisible();
      await expectStateLayout(page, 1220);

      const pane = await bounds(page.getByTestId('state-page-scroll'));
      const header = (name: string) =>
        page.locator('header').filter({ has: page.getByRole('heading', { name, exact: true }) });
      for (const [route, region] of [
        ['branches/main/history', header('History')],
        ['checks', header('Run')],
        ['pull-requests', header('Pull requests')],
        ['community', page.getByRole('heading', { name: 'Community', exact: true })],
        ['settings', page.locator('[data-repository-settings]')],
      ] as const) {
        await page.goto(`${path}/${route}`);
        await expect(page.locator('html')).toHaveAttribute('data-design', designVariant);
        await expectCentered(region, pane, 1220);
      }

      const schema = page.getByRole('region', { name: 'Schema definition' });
      const editor = page.getByRole('region', { name: 'Schema data editor' });
      await page.goto(`${path}/branches/main/schemas`);
      await expect(page.locator('html')).toHaveAttribute('data-design', designVariant);
      await expectCentered(header('Schema'), pane, 1220);
      await page.getByRole('link', { name: 'Edit in Studio', exact: true }).click();
      await page.getByRole('button', { name: 'Start editing schema', exact: true }).click();
      await expect(editor).toBeVisible();
      const initialEditor = await bounds(editor);
      await page.setViewportSize(wide);
      await expect
        .poll(async () => (await bounds(editor)).width)
        .toBeGreaterThan(initialEditor.width + 400);
      if (designVariant === 'design2') {
        expect((await bounds(schema)).width).toBeCloseTo(wide.width - navRight, 0);
      }
      await page.setViewportSize(mobile);
      await expect(editor).toBeVisible();
      expect(await schema.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(
        mobile.width
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(mobile.width);
      await page.setViewportSize(desktop);
      await expect
        .poll(async () => (await bounds(editor)).width)
        .toBeCloseTo(initialEditor.width, 0);
    } finally {
      await cleanupProject(request, projectId);
    }
  });
}

test('Workspace centers chat alone and gives split tools the remaining width', async ({
  page,
  request,
}) => {
  const { projectId } = await createTestProject(request);
  try {
    const project = await request.get(`${API_BASE}/projects/${projectId}`);
    expect(project.ok()).toBe(true);
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto(`${(await project.json()).data.canonical_path}/workspace-shell`);
    const workspace = page.getByRole('region', { name: 'Workspace', exact: true });
    const chat = workspace.getByRole('region', { name: 'Chat', exact: true });
    const tools = workspace.getByRole('region', { name: 'Tool panel', exact: true });
    const pane = await bounds(page.locator('[data-project-view="workspace-shell"]'));
    await expectCentered(chat, pane, 800);
    await workspace.getByRole('button', { name: 'Open tools', exact: true }).click();
    await expect(tools).toBeVisible();
    expect((await bounds(chat)).left).toBeCloseTo(pane.left + 20, 0);
    const panel = await bounds(tools);
    expect(panel.left + panel.width).toBeCloseTo(pane.left + pane.width - 20, 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(chat).toBeHidden();
    await expectCentered(tools, { left: 0, width: 390 }, 366);
    await workspace.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(tools).toBeHidden();
    await expectCentered(chat, { left: 0, width: 390 }, 366);
  } finally {
    await cleanupProject(request, projectId);
  }
});

test('Browsing, account and report pages share the same edges', async ({ page }) => {
  for (const path of [
    '/repositories',
    '/explore',
    '/explore/browse',
    '/settings/profile',
    '/deploy',
  ]) {
    await page.setViewportSize({ width: 1539, height: 900 });
    await page.goto(path);
    const body = page.locator('[data-page-frame]');
    await expectCentered(body, { left: 0, width: 1539 }, 1220);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectCentered(body, { left: 0, width: 390 }, 358);
    expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
});
