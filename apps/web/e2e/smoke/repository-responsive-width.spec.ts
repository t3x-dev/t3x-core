import { expect, test } from '@playwright/test';
import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';

for (const designVariant of ['design1', 'design2', 'design3']) {
  test(`${designVariant} resizes repository content on the open page`, async ({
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
      const routes = [
        {
          href: path,
          surface: page.getByTestId('state-overview'),
          content: page.getByRole('region', { name: 'Repository information' }),
        },
        {
          href: `${path}/branches/main/schemas`,
          surface: page.getByRole('region', { name: 'Schema definition' }),
          content: page.getByRole('region', { name: 'Schema data editor' }),
        },
      ];
      const widths: number[] = [];
      for (const { href, surface, content } of routes) {
        await page.setViewportSize({ width: 1632, height: 900 });
        await page.goto(href);
        await expect(page.locator('html')).toHaveAttribute('data-design', designVariant);
        await expect(content).toBeVisible();
        const initial = await content.evaluate((el) => el.getBoundingClientRect().width);
        await page.setViewportSize({ width: 2589, height: 900 });
        await expect
          .poll(() => content.evaluate((el) => el.getBoundingClientRect().width))
          .toBeGreaterThan(initial + 400);
        const surfaceWidth = await surface.evaluate((el) => el.getBoundingClientRect().width);
        widths.push(surfaceWidth);
        if (designVariant === 'design2') {
          const navRight = await page
            .getByRole('navigation', { name: 'Project views' })
            .evaluate((el) => el.getBoundingClientRect().right);
          expect(Math.abs(surfaceWidth - (2589 - navRight))).toBeLessThanOrEqual(1);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(content).toBeVisible();
        expect(
          await surface.evaluate((el) => el.getBoundingClientRect().right)
        ).toBeLessThanOrEqual(390);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          390
        );
        await page.setViewportSize({ width: 1632, height: 900 });
        await expect
          .poll(() => content.evaluate((el) => el.getBoundingClientRect().width))
          .toBeCloseTo(initial, 0);
      }
      expect(Math.abs(widths[0]! - widths[1]!)).toBeLessThanOrEqual(1);
    } finally {
      await cleanupProject(request, projectId);
    }
  });
}
