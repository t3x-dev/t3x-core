import { expect, type Page } from '@playwright/test';

export async function expectFixedSchemaReview(page: Page) {
  await expect(page).toHaveURL(/\/reviews\/\d+(?:\?|$)/);
  const number = new URL(page.url()).pathname.split('/').at(-1);
  const name = 'Review · #' + number;
  const review = page.getByRole('region', { name, exact: true });
  await expect(review.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(review).toContainText(/Workspace r\d+/);
}
