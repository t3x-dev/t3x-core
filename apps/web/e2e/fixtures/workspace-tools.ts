import type { Page } from '@playwright/test';

export async function openWorkspaceTool(
  page: Page,
  name:
    | 'Draft preview'
    | 'Edit Draft'
    | 'Review'
    | 'Structure'
    | 'Delivery'
    | 'Reset Draft Content…'
    | 'Source configuration'
) {
  const tabs = page.getByRole('tablist', { name: 'Draft tabs' });
  const openDraft = page.getByRole('button', { name: 'Open Draft' });
  await tabs.or(openDraft).first().waitFor();
  const opened = tabs.getByRole('tab', { name, exact: true });
  if (await opened.isVisible()) {
    await opened.click();
    return;
  }
  const launcher = tabs.getByRole('tab', { name: 'New tab' });
  if (await launcher.isVisible()) await launcher.click();
  else await openDraft.click();
  await page
    .getByRole('tabpanel', { name: 'New tab' })
    .getByRole('button', { name, exact: true })
    .click();
}
