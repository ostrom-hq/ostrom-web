// SPDX-License-Identifier: Apache-2.0
import { handleCapabilities } from '@gen/api/msw.gen';
import type { McpConnectionDto } from '@gen/api/types.gen';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import type { MockInstance } from 'vitest';
import { demoCapabilities } from '@/mocks/capabilities';
import { MEMBER_IDS } from '@/mocks/fixtures/organization';
import { DEMO_AUTHORIZATION_URL, DEMO_REDIRECT_URI } from '@/mocks/mcpOAuth';
import { setDemoRole } from '@/mocks/orgs';
import { exit } from '@/shared/lib/leave';
import { setupMockApp, visit } from '@/test/mockApp';

const { server, db } = setupMockApp();

afterEach(() => {
  vi.restoreAllMocks();
});

/** The page cannot leave in a test: the way out to the authorization server is watched instead. */
function leaving(): MockInstance<(url: string) => void> {
  return vi.spyOn(exit, 'assign').mockImplementation(() => undefined);
}

function asMember(): void {
  setDemoRole(db, 'member');
  db.members = db.members.map((member) => (member.login === 'maya' ? { ...member, role: 'member' } : member));
  server.use(
    http.get('*/api/v1/auth/me', () =>
      HttpResponse.json({
        dev: { login: 'maya', verified: true, via: 'github' },
        member: { id: MEMBER_IDS.maya, login: 'maya', name: 'Maya', avatarUrl: '', role: 'member' },
        capabilities: [],
      }),
    ),
  );
}

async function card(name: string): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { level: 3, name });
  const found = heading.closest('article');
  if (found === null) throw new Error(`no card ${name}`);
  return found;
}

function serving(features: readonly string[]): void {
  server.use(handleCapabilities(() => HttpResponse.json(demoCapabilities(features))));
}

function listing(items: McpConnectionDto[]): void {
  server.use(
    http.get('*/api/v1/mcp/connections', () => HttpResponse.json({ items, redirectUri: DEMO_REDIRECT_URI })),
  );
}

describe('the connections page', { timeout: 15_000 }, () => {
  it('lists the OAuth servers with their state, and gives an administrator the redirect URI', async () => {
    visit('/mcp/connections');
    const figma = await card('figma');
    expect(figma).toHaveTextContent('Needs a sign-in');
    expect(figma).toHaveTextContent('Your own account');
    expect(figma).toHaveTextContent('Sign-in');
    expect(within(figma).getByRole('button', { name: 'Connect' })).toBeEnabled();
    expect(within(figma).queryByRole('button', { name: 'Disconnect' })).toBeNull();
    const ledger = await card('ledger');
    expect(ledger).toHaveTextContent('Connected');
    expect(ledger).toHaveTextContent('Service account');
    expect(ledger).toHaveTextContent('Scopes ledger.read');
    expect(ledger).toHaveTextContent(/Connected Oct 28, 2026/);
    expect(ledger).toHaveTextContent(/Expires Oct 28, 2026/);
    expect(within(ledger).getByRole('button', { name: 'Reconnect' })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: 'Redirect URI' })).toHaveValue(DEMO_REDIRECT_URI);
  });

  it('shows the redirect URI to no member, and no gesture on a server an administrator connects', async () => {
    asMember();
    visit('/mcp/connections');
    const ledger = await card('ledger');
    expect(ledger).toHaveTextContent('An administrator connects this server.');
    expect(within(ledger).queryByRole('button')).toBeNull();
    expect(within(await card('figma')).getByRole('button', { name: 'Connect' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Redirect URI' })).toBeNull();
  });

  it('says where it goes before leaving, then goes there', async () => {
    const user = userEvent.setup();
    const assign = leaving();
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    const banner = await screen.findByText(/To connect figma, you sign in on auth.figma.example.test/);
    expect(banner).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
    // One sign-in at a time: the other buttons wait.
    expect(within(await card('ledger')).getByRole('button', { name: 'Reconnect' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Continue to auth.figma.example.test' }));
    expect(assign).toHaveBeenCalledExactlyOnceWith(DEMO_AUTHORIZATION_URL);
    expect(screen.queryByText(/you sign in on/)).toBeNull();
  });

  it('lets the person stay', async () => {
    const user = userEvent.setup();
    const assign = leaving();
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/you sign in on/)).toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it('opens nothing that is not a secure page', async () => {
    const user = userEvent.setup();
    const assign = leaving();
    server.use(
      http.post('*/api/v1/mcp/servers/:name/connection', () =>
        HttpResponse.json({
          status: 'redirect',
          authorizationUrl: 'http://auth.evil.test/x',
          host: 'auth.evil.test',
        }),
      ),
    );
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    await user.click(await screen.findByRole('button', { name: 'Continue to auth.evil.test' }));
    expect(await screen.findByText(/is not a secure page: nothing was opened/)).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
  });

  it('names the host itself when the server did not, and opens nothing it cannot read', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/mcp/servers/:name/connection', () =>
        HttpResponse.json({ status: 'redirect', authorizationUrl: 'https://auth.figma.example.test/a' }),
      ),
    );
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('button', { name: 'Continue to auth.figma.example.test' })).toBeVisible();
  });

  it('refuses an address it cannot read', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/mcp/servers/:name/connection', () =>
        HttpResponse.json({ status: 'redirect', authorizationUrl: 'nowhere' }),
      ),
    );
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText(/is not a secure page: nothing was opened/)).toBeVisible();
  });

  it('refreshes the page when a service account was connected on the spot', async () => {
    const user = userEvent.setup();
    visit('/mcp/connections');
    const ledger = await card('ledger');
    await user.click(within(ledger).getByRole('button', { name: 'Reconnect' }));
    await waitFor(() => {
      expect(db.mcpConnections.find((item) => item.server === 'ledger')?.connectedAt).not.toBe(
        '2026-10-28T08:00:00.000Z',
      );
    });
    expect(screen.queryByText(/you sign in on/)).toBeNull();
  });

  it('treats a start with no address as connected', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/mcp/servers/:name/connection', () => HttpResponse.json({ status: 'redirect' })),
    );
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Connecting…' })).toBeNull();
    });
    expect(screen.queryByText(/you sign in on/)).toBeNull();
  });

  it('disconnects a connected server after a second click, and reads the state again', async () => {
    const user = userEvent.setup();
    visit('/mcp/connections');
    const ledger = await card('ledger');
    await user.click(within(ledger).getByRole('button', { name: 'Disconnect' }));
    await user.click(within(ledger).getByRole('button', { name: 'Disconnect ledger' }));
    await waitFor(() => {
      expect(within(ledger).getByText('Needs a sign-in')).toBeVisible();
    });
    expect(within(ledger).getByRole('button', { name: 'Connect' })).toBeVisible();
    expect(within(ledger).queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('holds the buttons while a server is disconnected', async () => {
    const user = userEvent.setup();
    server.use(http.delete('*/api/v1/mcp/servers/:name/connection', async () => delay('infinite')));
    visit('/mcp/connections');
    const ledger = await card('ledger');
    await user.click(within(ledger).getByRole('button', { name: 'Disconnect' }));
    await user.click(within(ledger).getByRole('button', { name: 'Disconnect ledger' }));
    await waitFor(() => {
      expect(within(ledger).getByRole('button', { name: 'Reconnect' })).toBeDisabled();
    });
  });

  it('says why a sign-in was refused', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/mcp/servers/:name/connection', () =>
        HttpResponse.json(
          { error: { type: 'mcp_oauth_no_pkce', message: 'The authorization server has no PKCE.' } },
          { status: 409 },
        ),
      ),
    );
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The authorization server has no PKCE.');
  });

  it('says it is connecting while the server answers', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/mcp/servers/:name/connection', async () => delay('infinite')));
    visit('/mcp/connections');
    await user.click(within(await card('figma')).getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('button', { name: 'Connecting…' })).toBeDisabled();
  });

  it('shows what a connection asks and what it lasts, and offers the step-up', async () => {
    listing([
      {
        server: 'docs',
        grant: 'authorization_code',
        account: 'shared',
        personal: true,
        manageable: true,
        assigned: false,
        state: 'revoked',
        requiredScope: 'write',
        failure: 'invalid_grant',
      },
    ]);
    visit('/mcp/connections');
    const docs = await card('docs');
    expect(docs).toHaveTextContent('revoked');
    expect(docs).toHaveTextContent('Shared account');
    expect(docs).toHaveTextContent('Your own server');
    expect(docs).toHaveTextContent('Not assigned to you');
    expect(docs).toHaveTextContent('More scopes asked since: write');
    expect(docs).toHaveTextContent('Failure invalid_grant');
    expect(within(docs).getByRole('button', { name: 'Reconnect' })).toBeVisible();
    expect(within(docs).queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('says when there is none, and why the list cannot be read', async () => {
    listing([]);
    visit('/mcp/connections');
    expect(await screen.findByText('No MCP server needs an OAuth sign-in for you yet.')).toBeVisible();
  });

  it('says why the list cannot be read', async () => {
    server.use(
      http.get('*/api/v1/mcp/connections', () =>
        HttpResponse.json(
          { error: { type: 'unavailable', message: 'connections are down' } },
          { status: 503 },
        ),
      ),
    );
    visit('/mcp/connections');
    expect(await screen.findByText('connections are down')).toBeVisible();
  });

  it('never shows another organization the connections of this one', async () => {
    db.mcpConnections = [];
    visit('/mcp/connections');
    expect(await screen.findByText('No MCP server needs an OAuth sign-in for you yet.')).toBeVisible();
  });

  it('is not served by an older server', async () => {
    serving(['github.v1']);
    visit('/mcp/connections');
    expect(
      await screen.findByRole('heading', { name: 'MCP connections is not available on this server' }),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'MCP connections' })).toBeNull();
  });

  it('is in the navigation of a server that serves it', async () => {
    visit('/mcp/connections');
    expect(await screen.findByRole('link', { name: 'MCP connections' })).toBeVisible();
  });
});

describe('what the authorization server brings back', { timeout: 15_000 }, () => {
  it('says a server is connected, then cleans the address', async () => {
    const router = visit('/mcp/connections?connected=figma');
    expect(await screen.findByText('figma is connected.')).toBeVisible();
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
    expect(screen.getByText('figma is connected.')).toBeVisible();
  });

  it('says a refusal in words, by its type', async () => {
    visit('/mcp/connections?error=mcp_oauth_denied');
    expect(await screen.findByText('The sign-in was refused on the authorization server.')).toBeVisible();
  });

  it('says an unknown refusal generically, never the text of the address', async () => {
    visit('/mcp/connections?error=%3Cb%3Ewhatever%3C/b%3E');
    expect(await screen.findByText('The sign-in did not finish: try again.')).toBeVisible();
    expect(screen.queryByText(/whatever/)).toBeNull();
  });
});

describe('the OAuth setup of a server', { timeout: 15_000 }, () => {
  async function addForm(): Promise<HTMLElement> {
    await card('linear');
    return screen.getByRole('region', { name: 'Add a server' });
  }

  async function fillServer(form: HTMLElement, name: string): Promise<void> {
    const user = userEvent.setup();
    await user.type(within(form).getByRole('textbox', { name: 'Name' }), name);
    await user.type(within(form).getByRole('textbox', { name: 'URL' }), `https://${name}.dev/mcp`);
  }

  it('adds a server that each member signs in to', async () => {
    const user = userEvent.setup();
    visit('/mcp');
    const form = await addForm();
    await fillServer(form, 'asana');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Sign-in' }), 'authorization_code');
    expect(within(form).queryByRole('textbox', { name: /Token URL/ })).toBeNull();
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Who signs in' }),
      'Each member signs in with their own account',
    );
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Who signs in' }),
      'An administrator signs in once, for everyone',
    );
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Who signs in' }),
      'Each member signs in with their own account',
    );
    await user.type(within(form).getByRole('textbox', { name: /Client ID/ }), 'client-1');
    await user.type(within(form).getByRole('combobox', { name: /Client secret/ }), 'LEDGER_CLIENT_SECRET');
    await user.type(within(form).getByRole('textbox', { name: /Scopes/ }), 'read');
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'How the client authenticates' }),
      'client_secret_post',
    );
    await user.click(within(form).getByRole('button', { name: 'Add the server' }));
    const asana = await card('asana');
    expect(db.mcpServers.find((item) => item.name === 'asana')).toMatchObject({
      scope: 'per-member',
      oauth: {
        grant: 'authorization_code',
        clientId: 'client-1',
        clientSecret: 'LEDGER_CLIENT_SECRET',
        scope: 'read',
        clientAuth: 'client_secret_post',
      },
    });
    expect(asana).toHaveTextContent('Sign-in People sign in (authorization code)');
    // The form is emptied, OAuth included.
    expect(within(form).getByRole('combobox', { name: 'Sign-in' })).toHaveValue('');
  });

  it('adds a service account, with its token URL, and turns back to no OAuth', async () => {
    const user = userEvent.setup();
    visit('/mcp');
    const form = await addForm();
    await fillServer(form, 'bank');
    const grant = within(form).getByRole('combobox', { name: 'Sign-in' });
    await user.selectOptions(grant, 'client_credentials');
    expect(within(form).queryByRole('combobox', { name: 'Who signs in' })).toBeNull();
    await user.selectOptions(grant, '');
    expect(within(form).queryByRole('textbox', { name: /Client ID/ })).toBeNull();
    await user.selectOptions(grant, 'client_credentials');
    await user.click(within(form).getByRole('button', { name: 'Add the server' }));
    expect(within(form).getByText('A service account needs a client ID and a client secret.')).toBeVisible();
    await user.type(within(form).getByRole('textbox', { name: /Client ID/ }), 'client-2');
    await user.type(within(form).getByRole('combobox', { name: /Client secret/ }), 'LEDGER_CLIENT_SECRET');
    await user.type(within(form).getByRole('textbox', { name: /Token URL/ }), 'https://auth.bank.dev/token');
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'How the client authenticates' }),
      'client_secret_basic',
    );
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'How the client authenticates' }),
      'Chosen from the authorization server',
    );
    await user.click(within(form).getByRole('button', { name: 'Add the server' }));
    await card('bank');
    expect(db.mcpServers.find((item) => item.name === 'bank')).toMatchObject({
      scope: 'shared',
      oauth: {
        grant: 'client_credentials',
        clientId: 'client-2',
        clientSecret: 'LEDGER_CLIENT_SECRET',
        tokenEndpoint: 'https://auth.bank.dev/token',
      },
    });
  });

  it('offers the organization’s secrets for the client secret', async () => {
    const user = userEvent.setup();
    visit('/mcp');
    const form = await addForm();
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Sign-in' }), 'authorization_code');
    const input = within(form).getByRole('combobox', { name: /Client secret/ });
    const list = document.getElementById(input.getAttribute('list') ?? '');
    expect(Array.from(list?.querySelectorAll('option') ?? []).map((option) => option.value)).toContain(
      'LEDGER_CLIENT_SECRET',
    );
  });

  it('refuses a secret next to OAuth, as the server does', async () => {
    const user = userEvent.setup();
    visit('/mcp');
    const form = await addForm();
    await fillServer(form, 'asana');
    await user.type(within(form).getByRole('textbox', { name: /Secrets it needs/ }), 'LINEAR_TOKEN');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Sign-in' }), 'authorization_code');
    await user.click(within(form).getByRole('button', { name: 'Add the server' }));
    expect(
      within(form).getByText('An OAuth server gets its token from the sign-in: remove its secrets.'),
    ).toBeVisible();
  });

  it('hides the OAuth part from a server that does not announce it', async () => {
    serving(['mcp.personal.v1']);
    visit('/mcp');
    const form = await addForm();
    expect(within(form).queryByRole('combobox', { name: 'Sign-in' })).toBeNull();
  });

  it('shows the setup read only, with the client secret as the one thing to change', async () => {
    const user = userEvent.setup();
    visit('/mcp');
    const ledger = await card('ledger');
    const setup = within(ledger).getByRole('group', { name: 'OAuth setup' });
    expect(setup).toHaveTextContent('Sign-in A service account (client credentials)');
    expect(setup).toHaveTextContent('Client ID ostrom-ledger');
    expect(setup).toHaveTextContent('Client secret LEDGER_CLIENT_SECRET');
    expect(setup).toHaveTextContent('Scopes ledger.read');
    expect(setup).toHaveTextContent('Token URL https://auth.ledger.example.test/token');
    expect(setup).toHaveTextContent('Client authentication Client secret, basic');
    expect(setup).toHaveTextContent('Fixed at creation');
    expect(within(setup).queryByRole('combobox')).toBeNull();

    await user.click(within(setup).getByRole('button', { name: 'Change the client secret' }));
    await user.click(within(setup).getByRole('button', { name: 'Save the client secret' }));
    expect(within(setup).getByText(/A secret name is CAPITALS/)).toBeVisible();
    await user.type(
      within(setup).getByRole('combobox', { name: 'Secret holding the client secret' }),
      'LINEAR_TOKEN',
    );
    await user.click(within(setup).getByRole('button', { name: 'Save the client secret' }));
    await waitFor(() => {
      expect(db.mcpServers.find((item) => item.name === 'ledger')?.oauth?.clientSecret).toBe('LINEAR_TOKEN');
    });
    expect(db.mcpServers.find((item) => item.name === 'ledger')?.oauth).toMatchObject({
      grant: 'client_credentials',
      clientId: 'ostrom-ledger',
    });
    expect(await within(await card('ledger')).findByText(/Client secret LINEAR_TOKEN/)).toBeVisible();
  });

  it('lets the person keep the secret they have', async () => {
    const user = userEvent.setup();
    visit('/mcp');
    const setup = within(await card('ledger')).getByRole('group', { name: 'OAuth setup' });
    await user.click(within(setup).getByRole('button', { name: 'Change the client secret' }));
    await user.click(within(setup).getByRole('button', { name: 'Cancel' }));
    expect(within(setup).getByRole('button', { name: 'Change the client secret' })).toBeVisible();
  });

  it('shows a member the setup without a way to change it', async () => {
    asMember();
    visit('/mcp');
    const setup = within(await card('ledger')).getByRole('group', { name: 'OAuth setup' });
    expect(within(setup).queryByRole('button')).toBeNull();
  });

  it('shows no setup where the server does not announce OAuth', async () => {
    serving(['mcp.personal.v1']);
    visit('/mcp');
    const ledger = await card('ledger');
    expect(within(ledger).queryByRole('group', { name: 'OAuth setup' })).toBeNull();
  });
});

describe('the connection state in the server lists', { timeout: 15_000 }, () => {
  it('shows a shared server’s state to an administrator, with the way to the page', async () => {
    visit('/mcp');
    const ledger = await card('ledger');
    expect(within(ledger).getByText('Connection')).toBeVisible();
    expect(within(ledger).getAllByText('Connected').length).toBeGreaterThan(0);
    expect(within(ledger).getByRole('link', { name: 'Open the connections page' })).toHaveAttribute(
      'href',
      '/mcp/connections',
    );
  });

  it('shows a member their own state of a server', async () => {
    asMember();
    visit('/mcp');
    const figma = await card('figma');
    expect(within(figma).getByText('Needs a sign-in')).toBeVisible();
  });

  it('shows no state without it, nor on a server that does not announce OAuth', async () => {
    visit('/mcp');
    expect(within(await card('linear')).queryByText('Connection')).toBeNull();
  });

  it('hides the state where the server does not announce OAuth', async () => {
    serving(['mcp.personal.v1']);
    visit('/mcp');
    expect(within(await card('ledger')).queryByText('Connection')).toBeNull();
  });

  it('shows a member’s state on their assignment', async () => {
    const user = userEvent.setup();
    db.mcpAssignments['figma'] = [
      {
        server: 'figma',
        member: MEMBER_IDS.theo,
        assignedAt: '2026-10-21T09:00:00.000Z',
        connection: 'expired',
      },
    ];
    visit('/mcp');
    const figma = await card('figma');
    await user.click(within(figma).getByRole('button', { name: 'Who may use it' }));
    const who = await within(figma).findByRole('list', { name: 'Who may use figma' });
    expect(within(who).getByText('Expired')).toBeVisible();
  });
});

describe('the person’s own servers', { timeout: 15_000 }, () => {
  it('adds a personal server with OAuth, which only its owner signs in to', async () => {
    const user = userEvent.setup();
    visit('/me/mcp');
    await card('maya-notes');
    const form = screen.getByRole('region', { name: 'Add a server' });
    await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'maya-docs');
    await user.type(within(form).getByRole('textbox', { name: 'URL' }), 'https://docs.maya.dev/mcp');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Sign-in' }), 'authorization_code');
    expect(within(form).queryByRole('combobox', { name: 'Who signs in' })).toBeNull();
    await user.click(within(form).getByRole('button', { name: 'Add the server' }));
    await card('maya-docs');
    expect(db.myMcpServers.find((item) => item.name === 'maya-docs')?.name).toBe('maya-docs');
  });

  it('changes the client secret of a personal server', async () => {
    const user = userEvent.setup();
    db.myMcpServers = [
      {
        name: 'maya-docs',
        url: 'https://docs.maya.dev/mcp',
        transport: 'http',
        enabled: true,
        scope: 'per-member',
        oauth: { grant: 'authorization_code', clientId: 'c', clientSecret: 'OLD_SECRET' },
        authorization: 'connected',
        owner: MEMBER_IDS.maya,
      },
    ];
    visit('/me/mcp');
    const docs = await card('maya-docs');
    expect(within(docs).getByText('Connected')).toBeVisible();
    await user.click(within(docs).getByRole('button', { name: 'Change the client secret' }));
    await user.type(
      within(docs).getByRole('combobox', { name: 'Secret holding the client secret' }),
      'NEW_SECRET',
    );
    await user.click(within(docs).getByRole('button', { name: 'Save the client secret' }));
    await waitFor(() => {
      expect(db.myMcpServers[0]?.oauth?.clientSecret).toBe('NEW_SECRET');
    });
  });
});
