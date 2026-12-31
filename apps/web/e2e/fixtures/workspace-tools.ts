import { expect, type Page } from '@playwright/test';

/** What the chat opened beside it. */
export const workspacePanel = (page: Page) => page.getByRole('region', { name: 'Panel', exact: true });

/** The brief about this draft: its changes, checks, sources and branch. */
export async function openDraft(page: Page) {
  const panel = workspacePanel(page);
  await page.getByRole('button', { name: /^Draft( · \d+ changes?)?$/ }).click();
  await expect(panel.getByRole('heading', { name: 'Draft', exact: true })).toBeVisible();
  return panel;
}

/** Fix the draft as it is now, and show that fixed version with its decision. */
export async function prepareReview(page: Page) {
  const panel = await openDraft(page);
  await panel.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(panel.getByRole('button', { name: /^Commit( with override)?$/ })).toBeVisible();
  return panel;
}

/** Change one field the way a person does, and save it in the draft. */
export async function saveField(page: Page, name: string, value: string) {
  const panel = await openDraft(page);
  await panel.getByRole('button', { name: 'Edit a field' }).click();
  // The first edit on a branch starts a private draft.
  const start = panel.getByRole('button', { name: 'Start editing' });
  const search = panel.getByRole('searchbox', { name: 'Find a field to edit' });
  await expect(start.or(search)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await search.fill(name);
  await panel.getByRole('listitem').getByRole('button').first().click();
  await panel.getByRole('textbox', { name: /^New value/ }).fill(value);
  await panel.getByRole('button', { name: 'Apply edit' }).click();
  await openDraft(page);
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/authoring/actions') &&
      response.request().method() === 'POST'
  );
  await panel.getByRole('button', { name: 'Save selected changes' }).click();
  expect((await saved).ok()).toBe(true);
  await expect(panel.getByText('Changes saved')).toBeVisible();
}
