// SPDX-License-Identifier: Apache-2.0
import type { McpConnectionDto } from '@gen/api/types.gen';
import {
  canDisconnect,
  connectGesture,
  connectionsSearchSchema,
  connectionStateOf,
  connectionTone,
  hostOf,
} from './connections';

function connection(extra: Partial<McpConnectionDto> = {}): McpConnectionDto {
  return {
    server: 'figma',
    grant: 'authorization_code',
    account: 'member',
    personal: false,
    manageable: true,
    assigned: true,
    state: 'needs_authorization',
    ...extra,
  };
}

describe('connectionStateOf and connectionTone', () => {
  it('knows the four states and reads another one as unknown, neutral', () => {
    expect(connectionStateOf('expired')).toBe('expired');
    expect(connectionStateOf('revoked')).toBeUndefined();
    expect(
      ['connected', 'needs_authorization', 'expired', 'failed', 'revoked'].map((state) =>
        connectionTone(state),
      ),
    ).toEqual(['success', 'warning', 'danger', 'danger', 'neutral']);
  });
});

describe('connectGesture and canDisconnect', () => {
  it('connects a server that needs a sign-in, reconnects any other one and a step-up', () => {
    expect(connectGesture(connection())).toBe('connect');
    expect(connectGesture(connection({ state: 'connected' }))).toBe('reconnect');
    expect(connectGesture(connection({ state: 'expired' }))).toBe('reconnect');
    expect(connectGesture(connection({ state: 'failed' }))).toBe('reconnect');
    expect(connectGesture(connection({ state: 'other' }))).toBe('reconnect');
    expect(connectGesture(connection({ requiredScope: 'write' }))).toBe('reconnect');
    expect(connectGesture(connection({ requiredScope: null }))).toBe('connect');
  });

  it('offers nothing to someone who does not connect it', () => {
    expect(connectGesture(connection({ manageable: false }))).toBeUndefined();
    expect(canDisconnect(connection({ manageable: false, state: 'connected' }))).toBe(false);
  });

  it('disconnects a connected server only', () => {
    expect(canDisconnect(connection({ state: 'connected' }))).toBe(true);
    expect(canDisconnect(connection())).toBe(false);
  });
});

describe('connectionsSearchSchema', () => {
  it('reads a server name and a known error, and never free text', () => {
    expect(connectionsSearchSchema.parse({ connected: 'figma' })).toEqual({ connected: 'figma' });
    expect(connectionsSearchSchema.parse({ connected: '<b>x</b>' })).toEqual({});
    expect(connectionsSearchSchema.parse({ error: 'mcp_oauth_denied' })).toEqual({
      error: 'mcp_oauth_denied',
    });
    expect(connectionsSearchSchema.parse({ error: 'something else' })).toEqual({ error: 'unknown' });
    expect(connectionsSearchSchema.parse({})).toEqual({});
  });
});

describe('hostOf', () => {
  it('names the host of an address, and nothing for text that is not one', () => {
    expect(hostOf('https://auth.example.test:8443/authorize?x=1')).toBe('auth.example.test:8443');
    expect(hostOf('not an address')).toBeUndefined();
  });
});
