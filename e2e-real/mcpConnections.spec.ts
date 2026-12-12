// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { callFromPage, ownerOfNewOrganization, served } from './real';

test('an owner adds an OAuth server and finds it on the connections page, which says what the callback brings back', async ({
  page,
}) => {
  // Served on the server's main once its OAuth routes are in: a probe that fails is a broken server, never a skip.
  expect(await served(page, 'GET', '/api/v1/mcp/connections')).toBe(true);
  await ownerOfNewOrganization(page, 'otto');
  await page.goto('/mcp');
  const form = page.getByRole('region', { name: 'Add a server' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('figma');
  await form.getByRole('textbox', { name: 'URL' }).fill('https://mcp.figma.com/mcp');
  await form.getByRole('combobox', { name: 'Sign-in' }).selectOption('authorization_code');
  await form.getByRole('textbox', { name: /Scopes/ }).fill('files:read');
  await form.getByRole('button', { name: 'Add the server' }).click();
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'figma' }) });
  await expect(card.getByRole('group', { name: 'OAuth setup' })).toContainText('Scopes files:read');

  await page.goto('/mcp/connections');
  const connection = page.locator('article').filter({ has: page.getByRole('heading', { name: 'figma' }) });
  await expect(connection).toContainText('Needs a sign-in');
  await expect(connection.getByRole('button', { name: 'Connect' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Redirect URI' })).toHaveValue(
    /\/api\/v1\/mcp\/oauth\/callback$/,
  );

  // What the public callback sends the browser back with, put in words, then the address is clean.
  await page.goto('/mcp/connections?error=mcp_oauth_denied');
  await expect(page.getByText('The sign-in was refused on the authorization server.')).toBeVisible();
  await expect(page).toHaveURL(/\/mcp\/connections$/);
});

test('another organization never sees the first one’s OAuth servers, and cannot connect them', async ({
  page,
}) => {
  expect(await served(page, 'GET', '/api/v1/mcp/connections')).toBe(true);
  const ada = await ownerOfNewOrganization(page, 'ada');
  await page.goto('/mcp');
  const form = page.getByRole('region', { name: 'Add a server' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('vault');
  await form.getByRole('textbox', { name: 'URL' }).fill('https://mcp.vault.dev/mcp');
  await form.getByRole('combobox', { name: 'Sign-in' }).selectOption('authorization_code');
  await form.getByRole('button', { name: 'Add the server' }).click();
  await page.goto('/mcp/connections');
  await expect(page.getByRole('heading', { name: 'vault' })).toBeVisible();

  await ownerOfNewOrganization(page, 'bea');
  await page.goto('/mcp/connections');
  await expect(page.getByText('No MCP server needs an OAuth sign-in for you yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'vault' })).toHaveCount(0);
  // Naming the first organization does not open it: 404, as for an organization that does not exist.
  expect(
    (await callFromPage(page, 'POST', '/api/v1/mcp/servers/vault/connection', undefined, ada.id)).status,
  ).toBe(404);
  expect(
    (await callFromPage(page, 'DELETE', '/api/v1/mcp/servers/vault/connection', undefined, ada.id)).status,
  ).toBe(404);
});
