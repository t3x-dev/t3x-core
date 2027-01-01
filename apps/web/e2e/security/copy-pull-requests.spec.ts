import { expect, test } from '@playwright/test';
import { registerAndOnboard } from '../fixtures/accounts';
import { waitForRequestBudget } from '../fixtures/api-helpers';

const runId = `${Date.now()}-${process.pid}`;
const account = (letter: string) => ({
  username: `copy_${letter}_${runId}`,
  password: `copy-${letter}-password-123`,
  displayName: `Copy ${letter} ${runId}`,
  namespace: `copy-${letter}-${runId}`,
});
const owner = account('o');
const visitor = account('v');

test.describe('pull requests from a copy', () => {
  test.skip(
    process.env.T3X_E2E_AUTH_ENABLED !== '1',
    'Run through pnpm e2e:auth with authentication enabled.'
  );

  test('a visitor changes a copy, sends it to the original, and the owner merges', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    await waitForRequestBudget(request, 'fresh');
    const [ownerContext, accountContext, guestContext] = await Promise.all(
      ['198.51.100.40', '198.51.100.41', '198.51.100.42'].map((ip) =>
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
      const visitorPage = await accountContext!.newPage();
      await registerAndOnboard(visitorPage, visitor);

      const write = (
        who: typeof page,
        input: { namespace?: string; name?: string; id?: string; copy?: string; hotel?: string }
      ) =>
        who.evaluate(async ({ namespace, name, id, copy, hotel }) => {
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
          const project_id: string =
            id ??
            (
              await send('/projects', {
                name,
                namespace,
                ...(copy
                  ? { copy: { project_id: copy, with_content: true } }
                  : {
                      visibility: 'public',
                      confirm_publication: true,
                    }),
              })
            ).project_id;
          if (hotel) {
            const { branches } = await send(`/branches?project_id=${project_id}`);
            await send('/commits', {
              project_id,
              branch: 'main',
              expected_head:
                branches.find((branch: { name: string }) => branch.name === 'main')
                  ?.head_commit_hash ?? null,
              message: `Stay ${hotel}`,
              content: {
                trees: [{ key: 'trip', slots: { hotel }, children: [] }],
                relations: [],
              },
            });
          }
          return project_id;
        }, input);

      const original = `/${owner.namespace}/trip`;
      const id = await write(page, {
        namespace: owner.namespace,
        name: 'trip',
        hotel: 'near Gion',
      });
      await page.goto(`${original}/settings#visibility`);
      await page.getByRole('checkbox', { name: /all branches/ }).check();
      await page.getByRole('button', { name: 'Share values' }).click();
      await expect(page.getByText('Visibility saved as Public.')).toBeVisible();

      // The visitor makes a copy. An untouched copy has nothing to send.
      const copyId = await write(visitorPage, {
        namespace: visitor.namespace,
        name: 'my-trip',
        copy: id,
      });
      const copy = `/${visitor.namespace}/my-trip`;
      await visitorPage.goto(copy);
      await expect(visitorPage.getByText('trip.yaml', { exact: true })).toBeVisible();
      const line = visitorPage.getByRole('region', { name: 'Changes for the original' });
      await expect(line).toHaveCount(0);
      await write(visitorPage, { id: copyId, hotel: 'near the river' });
      await visitorPage.goto(copy);
      await expect(line).toBeVisible();
      await visitorPage.screenshot(shot('00-copy-changed'));
      await line.getByRole('link', { name: 'New pull request' }).click();
      await expect(visitorPage.getByRole('combobox', { name: 'From branch' })).toHaveText(
        'fix/my-trip'
      );
      await expect(visitorPage.getByRole('combobox', { name: 'Into branch' })).toHaveText(
        /^main$/
      );
      await expect(visitorPage.getByText('near the river').first()).toBeVisible();
      await visitorPage.getByLabel('Branch name').fill('fix/quieter-hotel');
      await visitorPage.getByLabel('Title').fill('A quieter hotel');
      await visitorPage.getByLabel('Description').fill('The first one is loud.');
      await visitorPage.screenshot({ ...shot('01-new-pull-request'), fullPage: true });
      await visitorPage.getByRole('button', { name: 'Create pull request' }).click();
      await expect(visitorPage).toHaveURL(new RegExp(`${original}/pull-requests\\?pr=1`));
      await expect(visitorPage.getByRole('heading', { name: /A quieter hotel/ })).toBeVisible();
      await expect(visitorPage.getByRole('button', { name: /Merge/ })).toHaveCount(0);
      await visitorPage.screenshot(shot('02-visitor-pull-request'));
      await visitorPage.goto(copy);
      await expect(
        visitorPage.getByRole('link', { name: 'Open pull request #1' })
      ).toBeVisible();
      await visitorPage.screenshot(shot('03-copy-sent'));
      await visitorPage.setViewportSize({ width: 390, height: 844 });
      await visitorPage.screenshot(shot('04-copy-phone'));

      // The owner reads it like any other pull request, and decides.
      await page.goto(`${original}/pull-requests?pr=1`);
      const merge = page.getByRole('button', { name: 'Merge PR' });
      await expect(merge).toBeEnabled({ timeout: 30_000 });
      await page.screenshot(shot('05-owner-pull-request'));
      await merge.click();
      await page.getByRole('button', { name: 'Confirm merge' }).click();
      await expect(page.getByText('Merged into main')).toBeVisible();
      await guest.goto(original);
      await expect(guest.getByText('near the river', { exact: true })).toBeVisible();
      // What the original has now is no longer offered.
      await visitorPage.goto(copy);
      await expect(visitorPage.getByText('trip.yaml', { exact: true })).toBeVisible();
      await expect(
        visitorPage.getByRole('region', { name: 'Changes for the original' })
      ).toHaveCount(0);
    } finally {
      await Promise.all([ownerContext, accountContext, guestContext].map((one) => one!.close()));
    }
  });
});
