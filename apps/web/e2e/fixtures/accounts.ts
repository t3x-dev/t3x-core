import { expect, type Page } from '@playwright/test';

/** Creates an account in the browser and gives it a personal space. */
export async function registerAndOnboard(
  page: Page,
  account: {
    username: string;
    password: string;
    displayName: string;
    namespace: string;
  }
): Promise<void> {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Create account', exact: true }).click();
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByLabel(/Display name/).fill(account.displayName);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL('/onboarding/namespace');
  await page.getByLabel('Personal namespace').fill(account.namespace);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(`/${account.namespace}`);
  await expect(page.getByRole('heading', { name: /^Repositories/ })).toBeVisible();
}
