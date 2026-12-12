// SPDX-License-Identifier: Apache-2.0
import { otherOrganization } from '@/mocks/fixtures/organization';
import { resetMockDb } from '@/mocks/handlers';
import { createMockServer } from '@/mocks/node';
import { setDemoRole } from '@/mocks/orgs';

const { server, db } = createMockServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  resetMockDb(db);
});
afterAll(() => {
  server.close();
});

async function call(method: string, path: string, org?: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`http://ostrom.test/api/v1/mcp${path}`, {
    method,
    headers: org === undefined ? {} : { 'Ostrom-Org': org },
  });
  const text = await response.text();
  return { status: response.status, body: text === '' ? undefined : (JSON.parse(text) as unknown) };
}

describe('mock MCP OAuth connections', () => {
  it('lists the demo organization’s OAuth servers with the redirect URI, and none for another organization', async () => {
    const mine = await call('GET', '/connections');
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({
      items: [{ server: 'figma' }, { server: 'ledger' }],
      redirectUri: 'https://ostrom.example.test/api/v1/mcp/oauth/callback',
    });
    db.otherOrganizations = [otherOrganization()];
    expect(await call('GET', '/connections', otherOrganization().id)).toMatchObject({
      body: { items: [] },
    });
  });

  it('makes a shared and a service account an administrator’s to connect', async () => {
    setDemoRole(db, 'member');
    db.members = db.members.map((member) =>
      member.login === 'maya' ? { ...member, role: 'member' } : member,
    );
    const page = (await call('GET', '/connections')).body as {
      items: { server: string; manageable: boolean }[];
    };
    const items = page.items;
    expect(items.map((item) => [item.server, item.manageable])).toEqual([
      ['figma', true],
      ['ledger', false],
    ]);
    expect((await call('POST', '/servers/ledger/connection')).status).toBe(403);
    expect((await call('DELETE', '/servers/ledger/connection')).status).toBe(403);
  });

  it('starts a sign-in with a redirect, and connects a service account on the spot', async () => {
    expect((await call('POST', '/servers/figma/connection')).body).toEqual({
      status: 'redirect',
      authorizationUrl: 'https://auth.figma.example.test/authorize?state=demo-state',
      host: 'auth.figma.example.test',
    });
    db.mcpConnections = db.mcpConnections.map((item) =>
      item.server === 'ledger'
        ? { ...item, state: 'failed', failure: 'invalid_client', requiredScope: 'x' }
        : item,
    );
    expect((await call('POST', '/servers/ledger/connection')).body).toEqual({ status: 'connected' });
    const ledger = db.mcpConnections.find((item) => item.server === 'ledger');
    expect(ledger?.state).toBe('connected');
    expect(ledger?.failure).toBeUndefined();
    expect(ledger?.requiredScope).toBeUndefined();
  });

  it('disconnects, and refuses what it does not know, another organization and a stale sign-in', async () => {
    expect((await call('DELETE', '/servers/ledger/connection')).status).toBe(204);
    const ledger = db.mcpConnections.find((item) => item.server === 'ledger');
    expect(ledger).toMatchObject({ state: 'needs_authorization' });
    expect(ledger?.connectedAt).toBeUndefined();
    expect((await call('POST', '/servers/nope/connection')).status).toBe(404);
    expect((await call('DELETE', '/servers/nope/connection')).status).toBe(404);
    db.otherOrganizations = [otherOrganization()];
    expect((await call('POST', '/servers/figma/connection', otherOrganization().id)).status).toBe(404);
    expect((await call('DELETE', '/servers/figma/connection', otherOrganization().id)).status).toBe(404);
    db.otherOrganizations = [];
    db.signedInAt = 0;
    expect((await call('POST', '/servers/figma/connection')).status).toBe(403);
    expect((await call('DELETE', '/servers/figma/connection')).status).toBe(403);
  });
});
