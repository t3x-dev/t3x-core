import { cleanupProject } from '../fixtures/api-helpers';
import {
  createRenewedWorkspaceFixture,
  readWorkspace,
  WORKSPACE_PRD,
} from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';

test('a saved draft field survives a visit to History while State stays on the linked commit', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'field-return');
  const capture = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(`journey-${name}.png`), animations: 'disabled' });
  const field = 'prd/summary/audience';
  const next = 'Teams checking an unpublished draft';
  const short = fixture.commitHash.replace(/^sha256:/, '').slice(0, 7);
  try {
    await page.goto(
      `${fixture.repoPath}/commits/1?view=structure&field=${encodeURIComponent(field)}`
    );
    const structure = page.getByRole('region', { name: 'State structure', exact: true });
    await expect(structure).toContainText(WORKSPACE_PRD.summary.audience);
    const original = page.url();
    await page.getByRole('link', { name: 'Propose change' }).click();
    const back = page.getByRole('link', { name: `Back to State · ${short}` });
    await expect(back).toBeVisible();
    const selected = page.getByRole('region', { name: 'Selected field' });
    await expect(selected).toContainText(field);
    await selected.getByRole('button', { name: 'Edit field' }).click();
    const editor = page.getByRole('textbox', { name: /^New value/ });
    await expect(editor).toHaveValue(WORKSPACE_PRD.summary.audience);
    await editor.fill(next);
    await page.getByRole('button', { name: 'Apply to working copy' }).click();
    await expect(page.getByText(/Applied to the working copy/)).toBeVisible();
    await capture('working');
    expect((await readWorkspace(request, fixture)).authoringLedger.compositionRevision).toBe(0);

    await page.getByRole('button', { name: 'Add tool' }).click();
    await page.getByRole('link', { name: 'Version history' }).click();
    const guard = page.getByRole('dialog', { name: 'Unsaved Content changes' });
    await expect(guard).toBeVisible();
    await expect(guard).toContainText('1 of 1 selected for your private draft on main');
    await expect(guard).toContainText(field);
    await capture('guard');
    await guard.getByRole('button', { name: 'Save selected and continue' }).click();
    const resume = page.getByRole('button', { name: 'Back to Workspace' });
    await expect(resume).toBeVisible();
    const saved = await readWorkspace(request, fixture);
    expect(saved.authoringLedger.compositionRevision).toBe(1);
    expect(saved.baseCommitHash).toBe(fixture.commitHash);
    await expect(page.getByRole('link', { name: `View State at ${short}` })).toBeVisible();
    const comparison = page.locator('[aria-current="location"]').filter({ hasText: field });
    await expect(comparison).toContainText(WORKSPACE_PRD.summary.audience);
    await expect(page.getByText(next, { exact: false })).toHaveCount(0);
    await comparison.scrollIntoViewIfNeeded();
    await capture('history');
    await resume.click();
    await expect(back).toBeVisible();
    await expect(page.getByRole('tab', { name: `Edit ${field}`, selected: true })).toBeVisible();
    await expect(editor).toHaveValue(next);
    const expired = page.getByRole('tab', { name: `${field} · r0 unavailable` });
    await expect(expired).toBeVisible();
    await capture('returned');
    await page.reload();
    await expect(editor).toHaveValue(next);
    await expired.click();
    await expect(page.getByRole('tabpanel')).not.toContainText(next);
    await expect(page.getByText('This draft revision is no longer available.')).toBeVisible();
    expect(await expired.evaluate((tab) => tab.scrollWidth <= tab.clientWidth)).toBe(true);
    await capture('expired');
    await page.getByRole('button', { name: 'Open the field at r1' }).click();
    await expect(selected).toContainText(next);
    await capture('newer');
    await back.click();
    await expect(page).toHaveURL(original);
    await expect(structure).toContainText(WORKSPACE_PRD.summary.audience);
    await expect(structure).not.toContainText(next);
    await capture('original');
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
