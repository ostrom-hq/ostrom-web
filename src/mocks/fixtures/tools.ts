// SPDX-License-Identifier: Apache-2.0
import type {
  ArgumentPolicyResponse,
  McpAssignmentResponse,
  McpCallDto,
  McpConnectionDto,
  McpServerDto,
  SecretResponse,
} from '@gen/api/types.gen';
import { MEMBER_IDS } from '@/mocks/fixtures/organization';
import type { HostedProcessRow } from '@/features/tools/components/HostedProcesses';

const servers: McpServerDto[] = [
  {
    name: 'linear',
    url: 'https://mcp.linear.app/mcp',
    transport: 'http',
    secretNames: ['LINEAR_TOKEN'],
    tools: ['list_issues', 'create_issue', 'update_issue'],
    enabled: true,
    scope: 'shared',
  },
  {
    name: 'sentry',
    url: 'https://mcp.sentry.dev/mcp',
    transport: 'http',
    enabled: false,
    scope: 'per-member',
  },
  // OAuth (mcp.oauth.v1): each member signs in to Figma; a service account reads the ledger for everyone.
  {
    name: 'figma',
    url: 'https://mcp.figma.com/mcp',
    transport: 'http',
    enabled: true,
    scope: 'per-member',
    oauth: { grant: 'authorization_code', scope: 'read' },
    authorization: 'needs_authorization',
  },
  {
    name: 'ledger',
    url: 'https://mcp.ledger.example.test/mcp',
    transport: 'http',
    enabled: true,
    scope: 'shared',
    oauth: {
      grant: 'client_credentials',
      clientId: 'ostrom-ledger',
      clientSecret: 'LEDGER_CLIENT_SECRET',
      scope: 'ledger.read',
      tokenEndpoint: 'https://auth.ledger.example.test/token',
      clientAuth: 'client_secret_basic',
    },
    connection: 'connected',
  },
];

const connections: McpConnectionDto[] = [
  {
    server: 'figma',
    grant: 'authorization_code',
    account: 'member',
    personal: false,
    manageable: true,
    assigned: true,
    state: 'needs_authorization',
  },
  {
    server: 'ledger',
    grant: 'client_credentials',
    account: 'service',
    personal: false,
    manageable: true,
    assigned: true,
    state: 'connected',
    scope: 'ledger.read',
    connectedAt: '2026-10-28T08:00:00.000Z',
    expiresAt: '2026-10-28T09:00:00.000Z',
  },
];

const secrets: SecretResponse[] = [
  {
    name: 'LINEAR_TOKEN',
    scope: 'org',
    createdAt: '2026-10-20T09:00:00.000Z',
    updatedAt: '2026-10-27T14:30:00.000Z',
    updatedBy: 'maya',
    version: 3,
  },
  {
    name: 'LEDGER_CLIENT_SECRET',
    scope: 'org',
    createdAt: '2026-10-24T08:00:00.000Z',
    updatedAt: '2026-10-24T08:00:00.000Z',
    updatedBy: 'lena',
    version: 1,
  },
  {
    name: 'ANTHROPIC_API_KEY',
    scope: 'org',
    createdAt: '2026-10-21T08:00:00.000Z',
    updatedAt: '2026-10-21T08:00:00.000Z',
    updatedBy: 'lena',
    version: 1,
  },
  {
    name: 'STRIPE_TEST_KEY',
    scope: 'team:billing',
    createdAt: '2026-10-22T10:00:00.000Z',
    updatedAt: '2026-10-22T10:00:00.000Z',
    updatedBy: 'samir',
    version: 1,
  },
];

const calls: McpCallDto[] = [
  {
    id: 'call-3',
    at: '2026-10-30T07:58:00.000Z',
    server: 'linear',
    tool: 'create_issue',
    dev: 'theo',
    durationMs: 412,
    ok: true,
    outcome: 'ok',
    responseBytes: 2048,
  },
  {
    id: 'call-2',
    at: '2026-10-30T07:40:00.000Z',
    server: 'linear',
    tool: 'list_issues',
    dev: 'maya',
    durationMs: 0,
    ok: false,
    outcome: 'error',
    responseBytes: 0,
  },
  {
    id: 'call-1',
    at: '2026-10-30T07:10:00.000Z',
    server: 'linear',
    tool: 'list_issues',
    dev: 'theo',
    durationMs: 98,
    ok: true,
    outcome: 'ok',
    responseBytes: 512,
  },
];

export function initialMcpServers(): McpServerDto[] {
  return structuredClone(servers);
}

/** The caller's OAuth servers as the connections page lists them. */
export function initialMcpConnections(): McpConnectionDto[] {
  return structuredClone(connections);
}

export function initialSecrets(): SecretResponse[] {
  return structuredClone(secrets);
}

/** Newest first. */
export function initialMcpCalls(): McpCallDto[] {
  return structuredClone(calls);
}

/** linear: everyone with every tool, and theo with two tools only; sentry: nobody yet. */
export function initialMcpAssignments(): Record<string, McpAssignmentResponse[]> {
  return {
    linear: [
      {
        server: 'linear',
        member: MEMBER_IDS.theo,
        tools: ['list_issues', 'create_issue'],
        assignedAt: '2026-10-21T09:00:00.000Z',
      },
      { server: 'linear', assignedAt: '2026-10-20T09:00:00.000Z' },
    ],
  };
}

/** linear refuses a new issue in the security team, and holds any deletion for a yes. */
export function initialMcpPolicies(): Record<string, ArgumentPolicyResponse[]> {
  return {
    linear: [
      {
        id: 'pol-1',
        tool: 'create_issue',
        conditions: [{ path: 'team', operator: 'EQUALS', value: 'SEC' }],
        effect: 'DENY',
        message: 'Security issues are filed by hand.',
        createdAt: '2026-10-22T09:00:00.000Z',
      },
      {
        id: 'pol-2',
        tool: '*',
        conditions: [],
        effect: 'REQUIRE_APPROVAL',
        message: 'A human says yes first.',
        createdAt: '2026-10-23T09:00:00.000Z',
      },
    ],
  };
}

/** The hosted stdio processes of the demo organization: a shared one running, a member's in backoff. */
export function initialMcpHosted(): HostedProcessRow[] {
  return [
    {
      server: 'filesystem',
      launcher: 'npm',
      package: '@modelcontextprotocol/server-filesystem@2026.1.14',
      state: 'ready',
      starts: 3,
      failures: 0,
      coldStartMs: 1840,
      memoryBytes: 96 * 1024 * 1024,
    },
    {
      server: 'notes',
      member: MEMBER_IDS.theo,
      username: 'theo',
      launcher: 'pypi',
      package: 'mcp-notes==0.4.2',
      state: 'backoff',
      failure: 'crashed',
      starts: 5,
      failures: 4,
      lastExitCode: 1,
      stderr: "Traceback (most recent call last):\n  ModuleNotFoundError: No module named 'notes_store'\n",
    },
  ];
}
