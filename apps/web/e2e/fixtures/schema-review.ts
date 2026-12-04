import { expect, type Page } from '@playwright/test';

export async function expectFixedSchemaReview(page: Page) {
  await expect(page).toHaveURL(/\/reviews\/\d+(?:\?|$)/);
  await expect(page.getByRole('heading', { name: /Review · Fixed snapshot/ })).toBeVisible();
}
