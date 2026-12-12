// SPDX-License-Identifier: Apache-2.0
import {
  handleConnectMcpServer,
  handleDisconnectMcpServer,
  handleListMcpConnections,
} from '@gen/api/msw.gen';
import type { McpConnectionDto, McpOAuthDto, McpServerDto } from '@gen/api/types.gen';
import { type HttpHandler, HttpResponse } from 'msw';
import { refusal } from './http';

/** The OAuth connections of the demo organization's servers (`mcp.oauth.v1`); another organization has none. */
export interface McpOAuthState {
  mcpServers: McpServerDto[];
  mcpConnections: McpConnectionDto[];
}

export interface McpOAuthDeps {
  readonly manages: (request: Request) => boolean;
  readonly inDemoOrg: (request: Request) => boolean;
  /** The sign-in is more than five minutes old: a write is refused with `step_up_required`. */
  readonly stale: () => boolean;
  readonly now: () => Date;
}

/** Ostrom's redirect URI, as the demo server announces it. */
export const DEMO_REDIRECT_URI = 'https://ostrom.example.test/api/v1/mcp/oauth/callback';
/** Where the demo's authorization server signs people in. */
export const DEMO_AUTHORIZATION_URL = 'https://auth.figma.example.test/authorize?state=demo-state';

/** A parsed OAuth block as the contract's: an absent field stays absent, never `undefined`. */
export function oauthFrom(write: {
  readonly grant: string;
  readonly clientId?: string | null | undefined;
  readonly clientSecret?: string | null | undefined;
  readonly scope?: string | null | undefined;
  readonly tokenEndpoint?: string | null | undefined;
  readonly clientAuth?: string | null | undefined;
}): McpOAuthDto {
  const oauth: McpOAuthDto = { grant: write.grant };
  if (write.clientId !== undefined) oauth.clientId = write.clientId;
  if (write.clientSecret !== undefined) oauth.clientSecret = write.clientSecret;
  if (write.scope !== undefined) oauth.scope = write.scope;
  if (write.tokenEndpoint !== undefined) oauth.tokenEndpoint = write.tokenEndpoint;
  if (write.clientAuth !== undefined) oauth.clientAuth = write.clientAuth;
  return oauth;
}

/** Whose to connect: a member's own account is theirs, a shared or a service account is an administrator's. */
function manageable(connection: McpConnectionDto, manages: boolean): boolean {
  return connection.account === 'member' || connection.personal || manages;
}

export function createMcpOAuthHandlers(state: () => McpOAuthState, deps: McpOAuthDeps): HttpHandler[] {
  return [
    handleListMcpConnections(({ request }) =>
      HttpResponse.json({
        items: deps.inDemoOrg(request)
          ? state().mcpConnections.map((connection) => ({
              ...connection,
              manageable: manageable(connection, deps.manages(request)),
            }))
          : [],
        redirectUri: DEMO_REDIRECT_URI,
      }),
    ),
    handleConnectMcpServer(({ request, params }) => {
      if (deps.stale())
        return refusal(403, 'step_up_required', 'Sign in again: your sign-in is more than five minutes old.');
      const connection = deps.inDemoOrg(request)
        ? state().mcpConnections.find((item) => item.server === params.name)
        : undefined;
      if (connection === undefined) return refusal(404, 'not_found', 'MCP server not found');
      if (!manageable(connection, deps.manages(request)))
        return refusal(403, 'forbidden', 'An administrator connects a shared server.');
      if (connection.grant === 'client_credentials') {
        const at = deps.now();
        const rest: McpConnectionDto = { ...connection };
        Reflect.deleteProperty(rest, 'requiredScope');
        Reflect.deleteProperty(rest, 'failure');
        state().mcpConnections = state().mcpConnections.map((item) =>
          item.server === params.name
            ? {
                ...rest,
                state: 'connected',
                connectedAt: at.toISOString(),
                expiresAt: new Date(at.getTime() + 3_600_000).toISOString(),
              }
            : item,
        );
        return HttpResponse.json({ status: 'connected' });
      }
      return HttpResponse.json({
        status: 'redirect',
        authorizationUrl: DEMO_AUTHORIZATION_URL,
        host: new URL(DEMO_AUTHORIZATION_URL).host,
      });
    }),
    handleDisconnectMcpServer(({ request, params }) => {
      if (deps.stale())
        return refusal(403, 'step_up_required', 'Sign in again: your sign-in is more than five minutes old.');
      const connection = deps.inDemoOrg(request)
        ? state().mcpConnections.find((item) => item.server === params.name)
        : undefined;
      if (connection === undefined) return refusal(404, 'not_found', 'MCP server not found');
      if (!manageable(connection, deps.manages(request)))
        return refusal(403, 'forbidden', 'An administrator disconnects a shared server.');
      const rest: McpConnectionDto = { ...connection };
      for (const key of ['connectedAt', 'expiresAt', 'scope', 'failure']) Reflect.deleteProperty(rest, key);
      state().mcpConnections = state().mcpConnections.map((item) =>
        item.server === params.name ? { ...rest, state: 'needs_authorization' } : item,
      );
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}
