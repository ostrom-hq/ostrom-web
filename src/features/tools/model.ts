// SPDX-License-Identifier: Apache-2.0
import type {
  ArgumentConditionDto,
  McpOAuthDto,
  ArgumentPolicyResponse,
  ArgumentPolicyRequest,
  McpAssignmentResponse,
  McpAssignmentRequest,
  McpServerDto,
  MemberResponse,
  SecretResponse,
} from '@gen/api/types.gen';

/** The name an agent calls the server by: lowercase, digits and dashes, as the server routes it. */
export const MCP_SERVER_NAME = /^[a-z][a-z0-9-]{0,39}$/;
/** A secret is an environment variable in the agent's sandbox. */
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
/** A server added here is reached over HTTP; a stdio server is hosted by the server and added with the CLI. TeamCode has no sse. */
export type Transport = 'http';

export function isTransport(value: string): value is Transport {
  return value === 'http';
}

/** The relay only reaches servers over TLS. */
export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Splits "A, B  C" into names, without blanks or repeats. */
export function parseNames(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter((name) => name !== ''))];
}

export const OAUTH_GRANTS = ['authorization_code', 'client_credentials'] as const;
export type OAuthGrant = (typeof OAUTH_GRANTS)[number];

export function isOAuthGrant(value: string): value is OAuthGrant {
  return OAUTH_GRANTS.some((grant) => grant === value);
}

export const CLIENT_AUTHS = ['client_secret_basic', 'client_secret_post', 'none'] as const;
export type ClientAuth = (typeof CLIENT_AUTHS)[number];

export function isClientAuth(value: string): value is ClientAuth {
  return CLIENT_AUTHS.some((auth) => auth === value);
}

/** What the OAuth part of the form holds; no grant means no OAuth. */
export interface OAuthDraft {
  readonly grant: OAuthGrant | '';
  /** Who signs in; a service account is always shared. */
  readonly sharing: 'shared' | 'per-member';
  readonly clientId: string;
  /** The name of a secret, never a value. */
  readonly clientSecret: string;
  readonly scope: string;
  readonly tokenEndpoint: string;
  readonly clientAuth: ClientAuth | '';
}

export const NO_OAUTH: OAuthDraft = {
  grant: '',
  sharing: 'shared',
  clientId: '',
  clientSecret: '',
  scope: '',
  tokenEndpoint: '',
  clientAuth: '',
};

export interface ServerDraft {
  readonly name: string;
  readonly url: string;
  readonly secrets: string;
  readonly oauth?: OAuthDraft | undefined;
}

export type OAuthProblem =
  | 'oauthCredential'
  | 'oauthClientId'
  | 'oauthScope'
  | 'oauthSecretName'
  | 'oauthSecretNeedsId'
  | 'oauthTokenEndpoint'
  | 'oauthServiceAccount'
  | 'oauthAuthNone'
  | 'oauthAuthNeedsSecret';

export type ServerDraftProblem = 'name' | 'url' | 'secret' | OAuthProblem;

/** A client identifier: printable ASCII without spaces, at most 2048 (the relay's rule). */
const CLIENT_ID = /^[\x21-\x7E]{1,2048}$/;
/** OAuth scope tokens (RFC 6749), separated by single spaces, at most 1024 characters. */
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]+$/;

export function isScope(value: string): boolean {
  return value.length <= 1024 && value.split(' ').every((token) => SCOPE_TOKEN.test(token));
}

function isTokenEndpoint(value: string): boolean {
  return value.startsWith('https://') && value.length <= 2048 && /^[^\s\p{Cc}]+$/u.test(value);
}

/** What the relay refuses in an OAuth setup, in the order the form reads, or the setup to send. */
export function checkOAuth(
  draft: OAuthDraft,
  hasCredential: boolean,
): { readonly problem: OAuthProblem } | { readonly oauth: McpOAuthDto | undefined } {
  if (draft.grant === '') return { oauth: undefined };
  if (hasCredential) return { problem: 'oauthCredential' };
  const clientId = draft.clientId.trim();
  const clientSecret = draft.clientSecret.trim();
  const scope = draft.scope.trim();
  const tokenEndpoint = draft.tokenEndpoint.trim();
  if (clientId !== '' && !CLIENT_ID.test(clientId)) return { problem: 'oauthClientId' };
  if (scope !== '' && !isScope(scope)) return { problem: 'oauthScope' };
  if (clientSecret !== '' && !SECRET_NAME.test(clientSecret)) return { problem: 'oauthSecretName' };
  if (clientSecret !== '' && clientId === '') return { problem: 'oauthSecretNeedsId' };
  if (draft.clientAuth === 'none' && clientSecret !== '') return { problem: 'oauthAuthNone' };
  if (
    (draft.clientAuth === 'client_secret_basic' || draft.clientAuth === 'client_secret_post') &&
    clientSecret === ''
  )
    return { problem: 'oauthAuthNeedsSecret' };
  const oauth: McpOAuthDto = { grant: draft.grant };
  if (clientId !== '') oauth.clientId = clientId;
  if (clientSecret !== '') oauth.clientSecret = clientSecret;
  if (scope !== '') oauth.scope = scope;
  if (draft.clientAuth !== '') oauth.clientAuth = draft.clientAuth;
  if (draft.grant === 'client_credentials') {
    if (clientId === '' || clientSecret === '') return { problem: 'oauthServiceAccount' };
    if (tokenEndpoint !== '') {
      if (!isTokenEndpoint(tokenEndpoint)) return { problem: 'oauthTokenEndpoint' };
      oauth.tokenEndpoint = tokenEndpoint;
    }
  }
  return { oauth };
}

/** What stops the server from being added, in the order the form reads, or the server to send. */
export function checkServer(
  draft: ServerDraft,
): { readonly problem: ServerDraftProblem; readonly detail?: string } | { readonly server: McpServerDto } {
  const name = draft.name.trim();
  if (!MCP_SERVER_NAME.test(name)) return { problem: 'name' };
  const url = draft.url.trim();
  if (!isHttpsUrl(url)) return { problem: 'url' };
  const secretNames = parseNames(draft.secrets);
  const wrong = secretNames.find((secret) => !SECRET_NAME.test(secret));
  if (wrong !== undefined) return { problem: 'secret', detail: wrong };
  const oauthDraft = draft.oauth ?? NO_OAUTH;
  const checked = checkOAuth(oauthDraft, secretNames.length > 0);
  if ('problem' in checked) return { problem: checked.problem };
  // `shared`: one credential for everyone, the org secrets above; the server takes `shared` or `per-member` only.
  // A service account is one identity for everyone; a sign-in is shared or each member's own.
  const scope = oauthDraft.grant === 'authorization_code' ? oauthDraft.sharing : 'shared';
  const server: McpServerDto = { name, url, transport: 'http', secretNames, enabled: true, scope };
  if (checked.oauth !== undefined) server.oauth = checked.oauth;
  return { server };
}

/** The secrets a server needs that the organization does not have: its calls fail until they exist. */
export function missingSecrets(server: McpServerDto, secrets: readonly SecretResponse[]): string[] {
  return (server.secretNames ?? []).filter((name) => !secrets.some((secret) => secret.name === name));
}

/** The prefix agents see before each relayed server: 1 to 32 of a-z 0-9 _ -, starting with a letter or digit. */
export const AGENT_PREFIX = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** What an agent calls a relayed server's tool: `mcp__<prefix>-<server>__<tool>`, dots turned to underscores. */
export function agentToolName(prefix: string, server: string): string {
  return `mcp__${prefix}-${server.replaceAll('.', '_')}__<tool>`;
}

/** A tool as the relay names it, or `*` for every tool of the server. */
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;
export const ANY_TOOL = '*';

export function isToolName(value: string): boolean {
  return TOOL_NAME.test(value);
}

export const CONDITION_OPERATORS = [
  'EQUALS',
  'NOT_EQUALS',
  'MATCHES',
  'PREFIX',
  'CONTAINS',
  'EXISTS',
  'ABSENT',
] as const satisfies readonly ArgumentConditionDto['operator'][];
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export function isConditionOperator(value: string): value is ConditionOperator {
  return CONDITION_OPERATORS.some((operator) => operator === value);
}

/** Operators that test whether the argument is there, with no operand. */
export function takesValue(operator: ConditionOperator): boolean {
  return operator !== 'EXISTS' && operator !== 'ABSENT';
}

export const POLICY_EFFECTS = [
  'DENY',
  'REQUIRE_APPROVAL',
] as const satisfies readonly ArgumentPolicyResponse['effect'][];
export type PolicyEffect = (typeof POLICY_EFFECTS)[number];

export function isPolicyEffect(value: string): value is PolicyEffect {
  return POLICY_EFFECTS.some((effect) => effect === value);
}

export interface ConditionDraft {
  readonly path: string;
  readonly operator: ConditionOperator;
  readonly value: string;
}

export interface PolicyDraft {
  readonly tool: string;
  readonly effect: PolicyEffect;
  readonly message: string;
  readonly conditions: readonly ConditionDraft[];
}

export type PolicyDraftProblem = 'tool' | 'message' | 'path' | 'value';

/** The relay's limits (`McpRules`): the message the agent is told, an argument path, a compared value. */
const MAX_MESSAGE = 500;
const MAX_PATH = 256;
const MAX_VALUE = 1024;

/** What stops the policy from being sent, in the order the form reads, or the request to send. */
export function checkPolicy(
  draft: PolicyDraft,
): { readonly problem: PolicyDraftProblem } | { readonly request: ArgumentPolicyRequest } {
  const tool = draft.tool.trim();
  if (tool !== ANY_TOOL && !isToolName(tool)) return { problem: 'tool' };
  const message = draft.message.trim();
  if (message === '' || message.length > MAX_MESSAGE) return { problem: 'message' };
  const conditions: ArgumentConditionDto[] = [];
  for (const condition of draft.conditions) {
    const path = condition.path.trim();
    if (path === '' || path.length > MAX_PATH) return { problem: 'path' };
    if (!takesValue(condition.operator)) {
      conditions.push({ path, operator: condition.operator });
      continue;
    }
    // The relay takes an empty value, but here it is a field left blank far more often than `equals ""`.
    if (condition.value === '' || condition.value.length > MAX_VALUE) return { problem: 'value' };
    conditions.push({ path, operator: condition.operator, value: condition.value });
  }
  return { request: { tool, effect: draft.effect, message, conditions } };
}

/** `all`: every member of the organization, the path's word for it. */
export const EVERYONE = 'all';

export interface AssignmentDraft {
  /** A member id, or `all`. */
  readonly member: string;
  /** Every tool, or only the listed ones. */
  readonly onlySome: boolean;
  readonly tools: string;
  readonly credentialSecret: string;
}

export type AssignmentDraftProblem = 'member' | 'noTool' | 'tool' | 'credential' | 'credentialEveryone';

/** What stops the assignment from being sent, or the member and the request to send. */
export function checkAssignment(
  draft: AssignmentDraft,
):
  | { readonly problem: AssignmentDraftProblem; readonly detail?: string }
  | { readonly member: string; readonly request: McpAssignmentRequest } {
  const member = draft.member.trim();
  if (member === '') return { problem: 'member' };
  const request: McpAssignmentRequest = {};
  if (draft.onlySome) {
    // An empty allowlist allows no call: the relay takes it, but here it is a list left blank, not a choice.
    const tools = parseNames(draft.tools);
    if (tools.length === 0) return { problem: 'noTool' };
    const wrong = tools.find((tool) => !isToolName(tool));
    if (wrong !== undefined) return { problem: 'tool', detail: wrong };
    request.tools = tools;
  }
  const credential = draft.credentialSecret.trim();
  if (credential !== '') {
    // A personal credential belongs to one member: the server refuses it with `all`.
    if (member === EVERYONE) return { problem: 'credentialEveryone' };
    if (!SECRET_NAME.test(credential)) return { problem: 'credential' };
    request.credentialSecret = credential;
  }
  return { member, request };
}

/** Everyone first, then members as listed. */
export function sortAssignments(assignments: readonly McpAssignmentResponse[]): McpAssignmentResponse[] {
  return [...assignments].sort(
    (a, b) => Number((a.member ?? undefined) !== undefined) - Number((b.member ?? undefined) !== undefined),
  );
}

/** "Maya Lind (maya)", or the login alone. */
export function memberLabel(member: MemberResponse): string {
  return member.name === '' ? member.login : `${member.name} (${member.login})`;
}

export const HOSTED_STATES = ['idle', 'starting', 'ready', 'failed', 'backoff', 'unknown'] as const;
export type HostedState = (typeof HOSTED_STATES)[number];

/** A state the host documents; anything else reads as `unknown`, as the server stores it. */
export function hostedStateOf(value: string): HostedState {
  return HOSTED_STATES.find((state) => state === value) ?? 'unknown';
}

/** Ready is healthy; a failure or a backoff needs a look; the rest is neither good nor bad. */
export function hostedTone(state: HostedState): 'success' | 'danger' | 'warning' | 'neutral' {
  switch (state) {
    case 'ready':
      return 'success';
    case 'failed':
      return 'danger';
    case 'backoff':
      return 'warning';
    case 'idle':
    case 'starting':
    case 'unknown':
      return 'neutral';
  }
}

/** Resident memory as a person reads it: 96 MiB, 1.5 GiB. */
export function formatMemory(bytes: number): string {
  const mib = Math.round(bytes / (1024 * 1024));
  return mib >= 1024 ? `${(bytes / 1024 ** 3).toFixed(1)} GiB` : `${String(mib)} MiB`;
}
