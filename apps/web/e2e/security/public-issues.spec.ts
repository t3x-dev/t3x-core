import { expect, test } from '@playwright/test';
import { registerAndOnboard } from '../fixtures/accounts';
import { waitForRequestBudget } from '../fixtures/api-helpers';

const runId = `${Date.now()}-${process.pid}`;
const account = (letter: string) => ({
  username: `issues_${letter}_${runId}`,
  password: `issues-${letter}-password-123`,
  displayName: `Issues ${letter} ${runId}`,
  namespace: `issues-${letter}-${runId}`,
});
const owner = account('o');
const visitor = account('v');

test.describe('issues of a public project', () => {
  test.skip(
    process.env.T3X_E2E_AUTH_ENABLED !== '1',
    'Run through pnpm e2e:auth with authentication enabled.'
  );

  test('everyone reads, a signed-in visitor answers, and the owner can limit it', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    await waitForRequestBudget(request, 'fresh');
    const [ownerContext, accountContext, guestContext] = await Promise.all(
      ['198.51.100.20', '198.51.100.21', '198.51.100.22'].map((ip) =>
        browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } })
      )
    );
    const page = await ownerContext!.newPage();
    const guest = await guestContext!.newPage();
    const shot = (name: string) => ({
      path: testInfo.outputPath(`${name}.png`),
      animations: 'disabled' as const,
    });
    try {
      await registerAndOnboard(page, owner);
      await registerAndOnboard(await accountContext!.newPage(), visitor);

      const created = await page.evaluate(async (namespace) => {
        const send = async (path: string, body: unknown) =>
          (
            await fetch(`/api/v1${path}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            })
          ).json();
        const { data } = await send('/projects', { name: 'trip', namespace });
        return send(`/projects/${data.project_id}/issues`, { title: 'Is the hotel too far?' });
      }, owner.namespace);
      expect(created.data.number).toBe(1);

      const address = `/${owner.namespace}/trip`;
      const issue = `${address}/issues/1`;
      await guest.goto(issue);
      await expect(guest).toHaveURL(/\/login/);

      // The owner makes the project public, with its issues.
      await page.goto(`${address}/settings#visibility`);
      await page.getByLabel('Project visibility').selectOption('public');
      await expect(page.getByLabel(/Who can write issues/)).toHaveValue('everyone');
      await page.getByRole('checkbox', { name: /all issues and answers/ }).check();
      await page.screenshot(shot('01-owner-settings'));
      await page.getByRole('button', { name: 'Save visibility' }).click();
      await expect(page.getByText('Visibility saved as Public.')).toBeVisible();

      // Without an account, people read and are asked to sign in.
      await guest.goto(address);
      await guest.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(guest.getByText(`@${owner.username}`)).toBeVisible();
      await guest.screenshot(shot('02-guest-list'));
      await guest.getByRole('link', { name: /Is the hotel too far/ }).click();
      await expect(guest.getByLabel('Your answer')).toHaveCount(0);
      await guest.screenshot(shot('03-guest-issue'));
      await guest.getByRole('link', { name: 'Sign in to answer' }).click();
      await guest.getByLabel('Username').fill(visitor.username);
      await guest.getByLabel('Password').fill(visitor.password);
      await guest.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(guest).toHaveURL(issue);

      // Signed in, a visitor answers, but closes only an own issue.
      await guest.getByLabel('Your answer').fill('It is ten minutes by train.');
      await expect(guest.getByRole('button', { name: 'Close with this reason' })).toHaveCount(0);
      await guest.getByRole('button', { name: 'Answer', exact: true }).click();
      await expect(guest.getByText('It is ten minutes by train.')).toBeVisible();
      await guest.screenshot(shot('04-visitor-answer'));
      await guest.goto(`${address}/community`);
      await guest.getByRole('link', { name: 'New issue' }).click();
      await guest.getByLabel('Title').fill('Which train?');
      await guest.getByRole('button', { name: 'Raise issue' }).click();
      await expect(guest).toHaveURL(`${address}/issues/2`);
      await guest.getByLabel('Your answer').fill('Found it.');
      await guest.getByRole('button', { name: 'Close with this reason' }).click();
      await expect(guest.getByRole('button', { name: 'Reopen' })).toBeVisible();

      // The owner sees both, and keeps the writing to the team from now on.
      await page.goto(issue);
      await expect(page.getByText('It is ten minutes by train.')).toBeVisible();
      await page.goto(`${address}/settings#visibility`);
      await page.getByLabel(/Who can write issues/).selectOption('members');
      await page.getByRole('button', { name: 'Save visibility' }).click();
      await expect(page.getByText('Visibility saved as Public.')).toBeVisible();
      await guest.goto(issue);
      await expect(guest.getByText('Only collaborators can write issues here.')).toBeVisible();
      await expect(guest.getByLabel('Your answer')).toHaveCount(0);
      await guest.setViewportSize({ width: 390, height: 844 });
      await guest.screenshot(shot('05-visitor-phone'));
    } finally {
      await Promise.all([ownerContext, accountContext, guestContext].map((one) => one!.close()));
    }
  });
});
