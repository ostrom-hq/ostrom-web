// SPDX-License-Identifier: Apache-2.0
import type { McpAssignmentResponse, McpServerDto, MemberResponse, SecretResponse } from '@gen/api/types.gen';
import {
  AGENT_PREFIX,
  agentToolName,
  type AssignmentDraft,
  checkAssignment,
  checkOAuth,
  checkPolicy,
  checkServer,
  EVERYONE,
  isClientAuth,
  isConditionOperator,
  isOAuthGrant,
  isScope,
  NO_OAUTH,
  type OAuthDraft,
  isHttpsUrl,
  isPolicyEffect,
  isToolName,
  formatMemory,
  hostedStateOf,
  hostedTone,
  isTransport,
  memberLabel,
  missingSecrets,
  parseNames,
  type PolicyDraft,
  sortAssignments,
  takesValue,
} from './model';

describe('isHttpsUrl', () => {
  it('accepts https only', () => {
    expect([isHttpsUrl('https://a.dev/mcp'), isHttpsUrl('http://a.dev'), isHttpsUrl('not a url')]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('isTransport', () => {
  it('knows http only, as TeamCode has no sse', () => {
    expect([isTransport('http'), isTransport('sse'), isTransport('stdio')]).toEqual([true, false, false]);
  });
});

describe('parseNames', () => {
  it('splits on commas and spaces, without blanks or repeats', () => {
    expect(parseNames(' A, B  C,A ')).toEqual(['A', 'B', 'C']);
    expect(parseNames('')).toEqual([]);
  });
});

describe('checkServer', () => {
  const draft = {
    name: ' linear ',
    url: ' https://mcp.linear.app/mcp ',
    secrets: 'LINEAR_TOKEN',
  };
  it('builds the server to send, trimmed and on', () => {
    expect(checkServer(draft)).toEqual({
      server: {
        name: 'linear',
        url: 'https://mcp.linear.app/mcp',
        transport: 'http',
        secretNames: ['LINEAR_TOKEN'],
        enabled: true,
        scope: 'shared',
      },
    });
  });
  it('says what is wrong, in the order the form reads', () => {
    expect(checkServer({ ...draft, name: 'Linear' })).toEqual({ problem: 'name' });
    expect(checkServer({ ...draft, url: 'http://x' })).toEqual({ problem: 'url' });
    expect(checkServer({ ...draft, secrets: 'OK, bad' })).toEqual({ problem: 'secret', detail: 'bad' });
  });
});

describe('missingSecrets', () => {
  it('lists what the server needs and the organization lacks', () => {
    const server: McpServerDto = {
      name: 'a',
      url: 'https://a',
      transport: 'http',
      secretNames: ['HAVE', 'LACK'],
      enabled: true,
      scope: 'shared',
    };
    const secrets: SecretResponse[] = [
      { name: 'HAVE', scope: 'org', createdAt: '', updatedAt: '', updatedBy: 'maya', version: 1 },
    ];
    expect(missingSecrets(server, secrets)).toEqual(['LACK']);
    const bare: McpServerDto = {
      name: 'b',
      url: 'https://b',
      transport: 'http',
      enabled: true,
      scope: 'shared',
    };
    expect(missingSecrets(bare, secrets)).toEqual([]);
  });
});

describe('the agent prefix', () => {
  it('is 1 to 32 of a-z 0-9 _ -, starting with a letter or a digit', () => {
    expect(['ostrom', 'a', '9-x_y', 'a'.repeat(32)].every((value) => AGENT_PREFIX.test(value))).toBe(true);
    expect(['', '-a', 'Acme', 'a b', 'a'.repeat(33)].some((value) => AGENT_PREFIX.test(value))).toBe(false);
  });

  it('names a tool as agents see it, dots turned to underscores', () => {
    expect(agentToolName('ostrom', 'linear')).toBe('mcp__ostrom-linear__<tool>');
    expect(agentToolName('acme', 'mcp.dev')).toBe('mcp__acme-mcp_dev__<tool>');
  });
});

describe('checkPolicy', () => {
  const draft: PolicyDraft = { tool: ' create_issue ', effect: 'DENY', message: ' No. ', conditions: [] };

  it('sends a policy with its conditions, without a value for the tests that take none', () => {
    expect(
      checkPolicy({
        ...draft,
        conditions: [
          { path: ' query ', operator: 'CONTAINS', value: 'DROP' },
          { path: 'options.database', operator: 'EXISTS', value: 'ignored' },
        ],
      }),
    ).toEqual({
      request: {
        tool: 'create_issue',
        effect: 'DENY',
        message: 'No.',
        conditions: [
          { path: 'query', operator: 'CONTAINS', value: 'DROP' },
          { path: 'options.database', operator: 'EXISTS' },
        ],
      },
    });
    expect(checkPolicy({ ...draft, tool: '*' })).toEqual({
      request: { tool: '*', effect: 'DENY', message: 'No.', conditions: [] },
    });
  });

  it('says the first problem in the order the form reads', () => {
    expect(checkPolicy({ ...draft, tool: 'a b' })).toEqual({ problem: 'tool' });
    expect(checkPolicy({ ...draft, message: '  ' })).toEqual({ problem: 'message' });
    expect(checkPolicy({ ...draft, message: 'x'.repeat(501) })).toEqual({ problem: 'message' });
    expect(checkPolicy({ ...draft, conditions: [{ path: ' ', operator: 'ABSENT', value: '' }] })).toEqual({
      problem: 'path',
    });
    expect(
      checkPolicy({ ...draft, conditions: [{ path: 'p'.repeat(257), operator: 'EXISTS', value: '' }] }),
    ).toEqual({ problem: 'path' });
    expect(
      checkPolicy({ ...draft, conditions: [{ path: 'q', operator: 'EQUALS', value: 'v'.repeat(1025) }] }),
    ).toEqual({ problem: 'value' });
  });

  it('takes a blank value for a forgotten one', () => {
    expect(checkPolicy({ ...draft, conditions: [{ path: 'q', operator: 'EQUALS', value: '' }] })).toEqual({
      problem: 'value',
    });
  });

  it('knows the operators and the effects', () => {
    expect([isConditionOperator('MATCHES'), isConditionOperator('LIKE')]).toEqual([true, false]);
    expect([takesValue('PREFIX'), takesValue('EXISTS'), takesValue('ABSENT')]).toEqual([true, false, false]);
    expect([isPolicyEffect('REQUIRE_APPROVAL'), isPolicyEffect('ALLOW')]).toEqual([true, false]);
    expect([isToolName('list_issues'), isToolName('*'), isToolName('')]).toEqual([true, false, false]);
  });
});

describe('checkAssignment', () => {
  const draft: AssignmentDraft = {
    member: EVERYONE,
    onlySome: false,
    tools: 'ignored',
    credentialSecret: '',
  };

  it('gives every tool or an allowlist, never an empty one', () => {
    expect(checkAssignment(draft)).toEqual({ member: 'all', request: {} });
    expect(checkAssignment({ ...draft, onlySome: true, tools: 'a, b a' })).toEqual({
      member: 'all',
      request: { tools: ['a', 'b'] },
    });
    expect(checkAssignment({ ...draft, onlySome: true, tools: ' , ' })).toEqual({ problem: 'noTool' });
  });

  it('gives one member their own credential, never everyone', () => {
    expect(checkAssignment({ ...draft, member: ' m-1 ', credentialSecret: ' MY_TOKEN ' })).toEqual({
      member: 'm-1',
      request: { credentialSecret: 'MY_TOKEN' },
    });
    expect(checkAssignment({ ...draft, credentialSecret: 'MY_TOKEN' })).toEqual({
      problem: 'credentialEveryone',
    });
    expect(checkAssignment({ ...draft, member: 'm-1', credentialSecret: 'lower' })).toEqual({
      problem: 'credential',
    });
  });

  it('says whom it lacks and which tool is wrong', () => {
    expect(checkAssignment({ ...draft, member: ' ' })).toEqual({ problem: 'member' });
    expect(checkAssignment({ ...draft, onlySome: true, tools: 'ok, a/b' })).toEqual({
      problem: 'tool',
      detail: 'a/b',
    });
  });
});

describe('sortAssignments and memberLabel', () => {
  it('puts everyone first', () => {
    const one: McpAssignmentResponse = { server: 's', member: 'm', assignedAt: 'x' };
    const all: McpAssignmentResponse = { server: 's', assignedAt: 'y' };
    expect(sortAssignments([one, all])).toEqual([all, one]);
  });

  it('names a member by name and login, or login alone', () => {
    const member: MemberResponse = {
      id: 'm',
      login: 'theo',
      name: '',
      avatarUrl: '',
      email: null,
      role: 'member',
      joinedAt: '2026-09-01T09:00:00Z',
    };
    expect(memberLabel(member)).toBe('theo');
    expect(memberLabel({ ...member, name: '' })).toBe('theo');
    expect(memberLabel({ ...member, name: 'Theo B' })).toBe('Theo B (theo)');
  });
});

describe('the hosted process states', () => {
  it('reads a state the host does not document as unknown', () => {
    expect(['ready', 'backoff', 'paused'].map(hostedStateOf)).toEqual(['ready', 'backoff', 'unknown']);
  });

  it('calls ready good, failed bad and a backoff a warning', () => {
    expect(['ready', 'failed', 'backoff', 'idle'].map((state) => hostedTone(hostedStateOf(state)))).toEqual([
      'success',
      'danger',
      'warning',
      'neutral',
    ]);
  });

  it('writes the memory in MiB, then in GiB', () => {
    expect([
      formatMemory(96 * 1024 * 1024),
      formatMemory(1536 * 1024 * 1024),
      formatMemory(1073000000),
    ]).toEqual(['96 MiB', '1.5 GiB', '1023 MiB']);
  });
});

describe('checkOAuth', () => {
  const base: OAuthDraft = { ...NO_OAUTH, grant: 'authorization_code' };

  it('sends nothing without a grant', () => {
    expect(checkOAuth(NO_OAUTH, true)).toEqual({ oauth: undefined });
  });

  it('refuses a credential next to OAuth', () => {
    expect(checkOAuth(base, true)).toEqual({ problem: 'oauthCredential' });
  });

  it('builds a sign-in with only what was typed, trimmed', () => {
    expect(checkOAuth(base, false)).toEqual({ oauth: { grant: 'authorization_code' } });
    expect(
      checkOAuth(
        {
          ...base,
          clientId: ' abc ',
          clientSecret: ' APP_SECRET ',
          scope: ' read write ',
          clientAuth: 'client_secret_post',
          tokenEndpoint: 'https://ignored.dev/token',
        },
        false,
      ),
    ).toEqual({
      oauth: {
        grant: 'authorization_code',
        clientId: 'abc',
        clientSecret: 'APP_SECRET',
        scope: 'read write',
        clientAuth: 'client_secret_post',
      },
    });
  });

  it('says what the relay refuses, in order', () => {
    expect(checkOAuth({ ...base, clientId: 'a b' }, false)).toEqual({ problem: 'oauthClientId' });
    expect(checkOAuth({ ...base, scope: 'a  b' }, false)).toEqual({ problem: 'oauthScope' });
    expect(checkOAuth({ ...base, scope: `a${' b'.repeat(600)}` }, false)).toEqual({ problem: 'oauthScope' });
    expect(checkOAuth({ ...base, clientId: 'abc', clientSecret: 'lower' }, false)).toEqual({
      problem: 'oauthSecretName',
    });
    expect(checkOAuth({ ...base, clientSecret: 'APP_SECRET' }, false)).toEqual({
      problem: 'oauthSecretNeedsId',
    });
    expect(
      checkOAuth({ ...base, clientId: 'abc', clientSecret: 'APP_SECRET', clientAuth: 'none' }, false),
    ).toEqual({
      problem: 'oauthAuthNone',
    });
    expect(checkOAuth({ ...base, clientAuth: 'client_secret_basic' }, false)).toEqual({
      problem: 'oauthAuthNeedsSecret',
    });
    expect(checkOAuth({ ...base, clientAuth: 'none' }, false)).toEqual({
      oauth: { grant: 'authorization_code', clientAuth: 'none' },
    });
  });

  it('asks a service account for a client ID and its secret, and an https token URL', () => {
    const service: OAuthDraft = { ...NO_OAUTH, grant: 'client_credentials' };
    expect(checkOAuth(service, false)).toEqual({ problem: 'oauthServiceAccount' });
    const complete = { ...service, clientId: 'abc', clientSecret: 'APP_SECRET' };
    expect(checkOAuth(complete, false)).toEqual({
      oauth: { grant: 'client_credentials', clientId: 'abc', clientSecret: 'APP_SECRET' },
    });
    expect(checkOAuth({ ...complete, tokenEndpoint: 'http://a.dev/token' }, false)).toEqual({
      problem: 'oauthTokenEndpoint',
    });
    expect(checkOAuth({ ...complete, tokenEndpoint: 'https://a.dev/to ken' }, false)).toEqual({
      problem: 'oauthTokenEndpoint',
    });
    expect(checkOAuth({ ...complete, tokenEndpoint: ' https://a.dev/token ' }, false)).toEqual({
      oauth: {
        grant: 'client_credentials',
        clientId: 'abc',
        clientSecret: 'APP_SECRET',
        tokenEndpoint: 'https://a.dev/token',
      },
    });
  });
});

describe('checkServer with OAuth', () => {
  const draft = { name: 'figma', url: 'https://mcp.figma.com/mcp', secrets: '' };

  it('sends the setup, shared for a service account and as chosen for a sign-in', () => {
    const signIn = { ...NO_OAUTH, grant: 'authorization_code', sharing: 'per-member' } as const;
    expect(checkServer({ ...draft, oauth: signIn })).toEqual({
      server: {
        name: 'figma',
        url: 'https://mcp.figma.com/mcp',
        transport: 'http',
        secretNames: [],
        enabled: true,
        scope: 'per-member',
        oauth: { grant: 'authorization_code' },
      },
    });
    const service = {
      ...NO_OAUTH,
      grant: 'client_credentials',
      sharing: 'per-member',
      clientId: 'abc',
      clientSecret: 'APP_SECRET',
    } as const;
    expect(checkServer({ ...draft, oauth: service })).toMatchObject({ server: { scope: 'shared' } });
  });

  it('refuses a credential and says an OAuth problem', () => {
    const oauth = { ...NO_OAUTH, grant: 'authorization_code' } as const;
    expect(checkServer({ ...draft, secrets: 'LINEAR_TOKEN', oauth })).toEqual({ problem: 'oauthCredential' });
  });

  it('sends no OAuth when none was chosen', () => {
    expect(checkServer(draft)).toEqual({
      server: {
        name: 'figma',
        url: 'https://mcp.figma.com/mcp',
        transport: 'http',
        secretNames: [],
        enabled: true,
        scope: 'shared',
      },
    });
  });
});

describe('the OAuth words', () => {
  it('knows its grants and client authentications, and no other', () => {
    expect([isOAuthGrant('client_credentials'), isOAuthGrant('password')]).toEqual([true, false]);
    expect([isClientAuth('none'), isClientAuth('private_key_jwt')]).toEqual([true, false]);
    expect([isScope('read write'), isScope('')].map(Boolean)).toEqual([true, false]);
  });
});
