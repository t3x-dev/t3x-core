import { expect, type Page } from '@playwright/test';

export async function expectFixedSchemaReview(page: Page) {
  await expect(page).toHaveURL(/\/reviews\/\d+(?:\?|$)/);
  const number = new URL(page.url()).pathname.split('/').at(-1);
  const name = 'Review · #' + number;
  const review = page.getByRole('region', { name, exact: true });
  await expect(review.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function confirmAdoption(page: Page) {
  const confirmation = page.getByRole('region', { name: 'Check your schema changes', exact: true });
  await expect(confirmation.getByRole('region', { name: 'Schema changes' })).toBeVisible();
  await confirmation.getByRole('button', { name: 'Continue to review', exact: true }).click();
}

/** Presses an entry of the More menu on the Schema page. */
export async function schemaMenu(page: Page, name: string) {
  await page.getByRole('button', { name: 'More schema actions', exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

export async function openModules(page: Page) {
  const toggle = page.getByRole('button', { name: /^Modules · / });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const modules = page.getByRole('complementary', { name: 'Available Schema sources' });
  await expect(modules).toBeVisible();
  return modules;
}

/** The row of a section or field in the Schema list. */
export function schemaRow(page: Page, path: string) {
  return page
    .getByRole('tree', { name: 'Schema fields' })
    .getByRole('treeitem')
    .filter({ has: page.locator(`[title="${path}"]`) });
}

/** Opens a field and presses Edit, so its name, type and rules can be changed. */
export async function openField(page: Page, path: string) {
  const row = schemaRow(page, path);
  if ((await row.getAttribute('aria-selected')) !== 'true') await row.click();
  const done = page.getByRole('button', { name: `Done editing ${path}`, exact: true });
  if (!(await done.isVisible()))
    await page.getByRole('button', { name: `Edit ${path}`, exact: true }).click();
  return {
    name: page.getByRole('textbox', { name: `Name ${path}`, exact: true }),
    type: page.getByLabel(`Type ${path}`, { exact: true }),
    required: page.getByLabel(`Required ${path}`, { exact: true }),
  };
}
