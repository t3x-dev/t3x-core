import { expect, test } from '@playwright/test';
import { registerAndOnboard } from '../fixtures/accounts';
import { waitForRequestBudget } from '../fixtures/api-helpers';

const runId = `${Date.now()}-${process.pid}`;
const account = (letter: string) => ({
  username: `pulls_${letter}_${runId}`,
  password: `pulls-${letter}-password-123`,
  displayName: `Pulls ${letter} ${runId}`,
  namespace: `pulls-${letter}-${runId}`,
});
const owner = account('o');
const visitor = account('v');

test.describe('pull requests of a public project', () => {
  test.skip(
    process.env.T3X_E2E_AUTH_ENABLED !== '1',
    'Run through pnpm e2e:auth with authentication enabled.'
  );

  test('everyone reads what the owner shares, and a signed-in visitor comments', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    await waitForRequestBudget(request, 'fresh');
    const [ownerContext, accountContext, guestContext] = await Promise.all(
      ['198.51.100.30', '198.51.100.31', '198.51.100.32'].map((ip) =>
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

      // A project with one open pull request, made by its owner.
      await page.evaluate(async (namespace) => {
        const send = async (path: string, body?: unknown) => {
          const response = await fetch(`/api/v1${path}`, {
            method: body ? 'POST' : 'GET',
            headers: { 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
          });
          const json = await response.json();
          if (!json.success) throw new Error(`${path}: ${JSON.stringify(json.error)}`);
          return json.data;
        };
        const { project_id } = await send('/projects', { name: 'trip', namespace });
        const commit = async (branch: string, hotel: string, expected_head: string | null) =>
          (
            await send('/commits', {
              project_id,
              branch,
              expected_head,
              message: `Stay ${hotel}`,
              content: {
                trees: [{ key: 'trip', slots: { hotel }, children: [] }],
                relations: [],
              },
            })
          ).commit.digest;
        const head = await commit('main', 'near Gion', null);
        await send('/branches', { project_id, name: 'hotels', head_commit_hash: head });
        const proposed = await commit('hotels', 'near the river', head);
        await send(`/projects/${project_id}/pull-requests`, {
          title: 'A quieter hotel',
          description: 'The first one is loud.',
          source_branch: 'hotels',
          target_branch: 'main',
          expected_source_commit_id: proposed,
          expected_target_commit_id: head,
        });
      }, owner.namespace);

      const address = `/${owner.namespace}/trip`;
      const pull = `${address}/pull-requests?pr=1`;

      // Sharing only main keeps the branch and its pull request closed.
      await page.goto(`${address}/settings#visibility`);
      await page.getByLabel('Project visibility').selectOption('public');
      await page.getByLabel(/What everyone can read/).selectOption('values');
      await page.getByRole('checkbox', { name: /history of main/ }).check();
      await page.getByRole('button', { name: 'Save visibility' }).click();
      await expect(page.getByText('Visibility saved as Public.')).toBeVisible();
      await guest.goto(address);
      await expect(guest.getByText('near Gion', { exact: true })).toBeVisible();
      await expect(guest.getByRole('link', { name: 'Reviews', exact: true })).toHaveCount(0);
      await guest.goto(`${address}/branches/hotels`);
      await expect(guest.getByText('near the river')).toHaveCount(0);
      await guest.goto(pull);
      await expect(
        guest.getByText('The pull requests of this project are not public')
      ).toBeVisible();

      // The owner opens all branches.
      await page.getByLabel(/What everyone can read/).selectOption('all');
      await page.getByRole('checkbox', { name: /all other branches/ }).check();
      await page.screenshot(shot('01-owner-settings'));
      await page.getByRole('button', { name: 'Save visibility' }).click();
      await expect(page.getByText('Visibility saved as Public.')).toBeVisible();

      // A guest changes the branch, then reads the pull request.
      await guest.goto(address);
      await guest.getByRole('button', { name: /current branch main/ }).click();
      await guest.getByRole('menuitemradio', { name: /hotels/ }).click();
      await expect(guest).toHaveURL(`${address}/branches/hotels`);
      await expect(guest.getByText('near the river', { exact: true })).toBeVisible();
      await guest.screenshot(shot('02-guest-branch'));
      await guest.getByRole('link', { name: 'Reviews', exact: true }).click();
      await expect(guest.getByText(`@${owner.username}`)).toBeVisible();
      await guest.screenshot(shot('03-guest-list'));
      await guest.getByRole('link', { name: /A quieter hotel/ }).click();
      await expect(guest.getByText('near the river', { exact: true })).toBeVisible();
      await expect(guest.getByLabel('Add a comment')).toHaveCount(0);
      await guest.screenshot(shot('04-guest-pull-request'));

      // Signed in, the visitor comments on the same page, and decides nothing.
      await guest.getByRole('link', { name: 'Sign in to comment' }).click();
      await guest.getByLabel('Username').fill(visitor.username);
      await guest.getByLabel('Password').fill(visitor.password);
      await guest.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(guest).toHaveURL(new RegExp(`${address}/pull-requests\\?pr=1`));
      await guest.getByLabel('Add a comment').fill('Is breakfast included?');
      await guest.getByRole('button', { name: 'Comment', exact: true }).click();
      await expect(
        guest.getByRole('list', { name: 'Comments' }).getByText('Is breakfast included?')
      ).toBeVisible();
      await expect(guest.getByRole('button', { name: /Resolve|Merge|Close/ })).toHaveCount(0);
      await guest.screenshot(shot('05-visitor-comment'));
      await guest.setViewportSize({ width: 390, height: 844 });
      await guest.screenshot(shot('06-visitor-phone'));

      // The owner sees who wrote it, and can resolve it.
      await page.goto(pull);
      await expect(page.getByText('Is breakfast included?')).toBeVisible();
      await expect(page.getByText(/commented as a visitor/)).toBeVisible();
      await page.screenshot(shot('07-owner-pull-request'));
      await page.getByRole('button', { name: /^Resolve comment/ }).click();
      await expect(page.getByText(/^Resolved by/)).toBeVisible();
    } finally {
      await Promise.all([ownerContext, accountContext, guestContext].map((one) => one!.close()));
    }
  });
});
