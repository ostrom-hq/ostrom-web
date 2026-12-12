// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { openScreen } from './navigation';

test('an admin connects a member server, reconnects a service account and disconnects it', async ({
  page,
}) => {
  // The authorization server is not reached by a test: the page that would open there is answered here.
  await page.route('https://auth.figma.example.test/**', async (route) => {
    await route.fulfill({ contentType: 'text/html', body: '<title>Sign in to Figma</title>' });
  });
  await page.goto('/mcp');
  await openScreen(page, 'MCP connections');
  await expect(page.getByRole('heading', { level: 1, name: 'MCP connections' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Redirect URI' })).toHaveValue(
    /\/api\/v1\/mcp\/oauth\/callback$/,
  );

  const ledger = page.locator('article').filter({ has: page.getByRole('heading', { name: 'ledger' }) });
  await expect(ledger).toContainText('Connected');
  await ledger.getByRole('button', { name: 'Disconnect' }).click();
  await ledger.getByRole('button', { name: 'Disconnect ledger' }).click();
  await expect(ledger).toContainText('Needs a sign-in');
  await ledger.getByRole('button', { name: 'Connect' }).click();
  await expect(ledger).toContainText('Connected');

  // The host is said before the browser leaves.
  const figma = page.locator('article').filter({ has: page.getByRole('heading', { name: 'figma' }) });
  await figma.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText(/you sign in on auth\.figma\.example\.test/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue to auth.figma.example.test' }).click();
  await expect(page).toHaveURL(/^https:\/\/auth\.figma\.example\.test\/authorize/);
});

test('the page the authorization server sends the browser back to says what happened, then cleans the address', async ({
  page,
}) => {
  await page.goto('/mcp/connections?connected=figma');
  await expect(page.getByText('figma is connected.')).toBeVisible();
  await expect(page).toHaveURL(/\/mcp\/connections$/);
  await page.goto('/mcp/connections?error=mcp_oauth_browser_mismatch');
  await expect(
    page.getByText('This sign-in was started in another browser session: start it again from here.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/mcp\/connections$/);
});

test('a member connects their own account and leaves a shared server to an administrator', async ({
  page,
}) => {
  await page.addInitScript("localStorage.setItem('ostrom.mock.role', 'member')");
  await page.goto('/mcp/connections');
  const ledger = page.locator('article').filter({ has: page.getByRole('heading', { name: 'ledger' }) });
  await expect(ledger).toContainText('An administrator connects this server.');
  await expect(ledger.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Redirect URI' })).toHaveCount(0);
  const figma = page.locator('article').filter({ has: page.getByRole('heading', { name: 'figma' }) });
  await expect(figma.getByRole('button', { name: 'Connect' })).toBeVisible();
});

test('an admin adds a server with a service account sign-in, whose setup then reads fixed', async ({
  page,
}) => {
  await page.goto('/mcp');
  const form = page.getByRole('region', { name: 'Add a server' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('bank');
  await form.getByRole('textbox', { name: 'URL' }).fill('https://mcp.bank.dev/mcp');
  await form.getByRole('combobox', { name: 'Sign-in' }).selectOption('client_credentials');
  await form.getByRole('textbox', { name: /Client ID/ }).fill('ostrom-bank');
  const secret = form.getByRole('combobox', { name: /Client secret/ });
  await secret.fill('LEDGER_CLIENT_SECRET');
  // A phone shows the suggestions of the secret names over the button until the field is left.
  await secret.blur();
  await form.getByRole('button', { name: 'Add the server' }).click();
  const bank = page.locator('article').filter({ has: page.getByRole('heading', { name: 'bank' }) });
  const setup = bank.getByRole('group', { name: 'OAuth setup' });
  await expect(setup).toContainText('Client ID ostrom-bank');
  await expect(setup).toContainText('Fixed at creation');
  await expect(setup.getByRole('combobox', { name: 'Sign-in' })).toHaveCount(0);
});

test('the connections of another organization never show the first one’s', async ({ page }) => {
  await page.addInitScript("localStorage.setItem('ostrom.mock.memberships', 'two')");
  await page.goto('/mcp/connections');
  await page
    .getByRole('dialog', { name: 'Which organization?' })
    .getByRole('button', { name: 'Globex' })
    .click();
  await expect(page.getByText('No MCP server needs an OAuth sign-in for you yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ledger' })).toHaveCount(0);
});
