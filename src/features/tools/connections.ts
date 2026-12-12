// SPDX-License-Identifier: Apache-2.0
import type { McpConnectionDto } from '@gen/api/types.gen';
import { z } from 'zod/mini';
import type { BadgeTone } from '@/shared/ui/Badge';
import { MCP_SERVER_NAME } from './model';

/** The states a connection is in (`mcp.oauth.v1`); the list is open, a newer server may send another one. */
export const CONNECTION_STATES = ['connected', 'needs_authorization', 'expired', 'failed'] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

export function connectionStateOf(value: string): ConnectionState | undefined {
  return CONNECTION_STATES.find((state) => state === value);
}

/** Connected is healthy; a connection that needs a sign-in waits for a person; expired and failed need a look. */
export function connectionTone(value: string): BadgeTone {
  switch (connectionStateOf(value)) {
    case 'connected':
      return 'success';
    case 'needs_authorization':
      return 'warning';
    case 'expired':
    case 'failed':
      return 'danger';
    case undefined:
      return 'neutral';
  }
}

/**
 * The sign-in a person may start from the page: only for a server they connect themselves (`manageable`). A server that
 * needs one is connected; every other one, and a connection that asked for more scopes since (a step-up), is
 * reconnected.
 */
export function connectGesture(connection: McpConnectionDto): 'connect' | 'reconnect' | undefined {
  if (!connection.manageable) return undefined;
  const needsOne = connection.state === 'needs_authorization';
  const asksMore = connection.requiredScope !== undefined && connection.requiredScope !== null;
  return needsOne && !asksMore ? 'connect' : 'reconnect';
}

/** Tokens are deleted from a connected server, by the one who may connect it. */
export function canDisconnect(connection: McpConnectionDto): boolean {
  return connection.manageable && connection.state === 'connected';
}

/**
 * The error types of the public callback the console puts in its own words (`/mcp/connections?error=<type>`); any
 * other type reads as `unknown`.
 */
export const CALLBACK_ERRORS = [
  'mcp_oauth_flow_not_found',
  'mcp_oauth_browser_mismatch',
  'mcp_oauth_issuer_mismatch',
  'mcp_oauth_denied',
  'mcp_oauth_assignment_changed',
  'mcp_oauth_unreachable',
  'mcp_oauth_token',
  'mcp_oauth_discovery',
  'mcp_oauth_registration',
  'mcp_oauth_client_required',
  'mcp_oauth_no_pkce',
  'mcp_oauth_server_changed',
  'mcp_oauth_failed',
] as const;

/**
 * `/mcp/connections?connected=<server>` or `?error=<type>`, as the server's callback sends the browser back. The
 * address never carries free text: a server is a name the relay accepts, an error is a type put in words here.
 */
export const connectionsSearchSchema = z.object({
  connected: z.catch(z.optional(z.string().check(z.regex(MCP_SERVER_NAME))), undefined),
  error: z.catch(z.optional(z.enum([...CALLBACK_ERRORS, 'unknown'])), 'unknown'),
});
export type ConnectionsSearch = z.infer<typeof connectionsSearchSchema>;

/** What the callback brought back, kept for the page's life once the address is cleaned. */
export interface ConnectionsOutcome {
  readonly connected: string | undefined;
  readonly error: NonNullable<ConnectionsSearch['error']> | undefined;
}

/** The host of an address the server named, to say where a sign-in goes; nothing for an address that is not one. */
export function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}
