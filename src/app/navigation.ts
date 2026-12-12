// SPDX-License-Identifier: Apache-2.0
import type { FeatureKey } from '@/shared/capabilities/model';

/** The console's screens, in the order the navigation shows them: the bar on a wide screen, the menu on a phone. */
interface NavLink {
  readonly to: string;
  readonly label: string;
  /** The server feature the screen needs: without it, the entry is hidden and the address says so. */
  readonly feature?: FeatureKey;
  /** Only for a person who administers the instance, and only where the server says it serves the feature. */
  readonly instanceAdmin?: true;
  /** The screen is an owner's or an admin's: the entry is hidden from the others (their calls are refused, 403). */
  readonly adminOnly?: true;
}

export const NAV_LINKS = [
  { to: '/', label: 'home' },
  { to: '/yes', label: 'yes' },
  { to: '/waits', label: 'waits', feature: 'waits.v1' },
  { to: '/sessions', label: 'sessions' },
  { to: '/receipts', label: 'receipts' },
  { to: '/members', label: 'members' },
  { to: '/github', label: 'github', feature: 'github.v1' },
  { to: '/workflows', label: 'workflows' },
  { to: '/runs', label: 'runs' },
  { to: '/approvers', label: 'approvers' },
  { to: '/rules', label: 'rules' },
  { to: '/activity', label: 'activity' },
  { to: '/decisions', label: 'decisions' },
  { to: '/audit', label: 'audit' },
  { to: '/policy', label: 'policy' },
  { to: '/mcp', label: 'mcp' },
  { to: '/mcp/connections', label: 'mcpConnections', feature: 'mcp.oauth.v1' },
  { to: '/me/mcp', label: 'myMcp', feature: 'mcp.personal.v1' },
  { to: '/secrets', label: 'secrets' },
  { to: '/environment', label: 'environment', feature: 'environment.v1', adminOnly: true },
  { to: '/me/environment', label: 'myEnvironment', feature: 'environment.v1' },
  { to: '/skills', label: 'skills', feature: 'skills.v1' },
  { to: '/hooks', label: 'hooks', feature: 'hooks.v1' },
  { to: '/import', label: 'import', feature: 'import.teamcode.v1' },
  { to: '/spend', label: 'spend' },
  { to: '/billing', label: 'billing', feature: 'billing.v1' },
  { to: '/settings', label: 'settings' },
  { to: '/account', label: 'account' },
  { to: '/me/notifications', label: 'myNotifications', feature: 'notifications.v1' },
  { to: '/tokens', label: 'tokens' },
  { to: '/cloud', label: 'cloud', feature: 'runners.cloud.v1' },
  { to: '/cloud/admin', label: 'cloudAdmin', feature: 'cloud.admin.v1' },
  { to: '/automations', label: 'automations', feature: 'automations.v1' },
  { to: '/artifacts', label: 'artifacts', feature: 'artifacts.v1' },
  { to: '/webhooks', label: 'webhooks', feature: 'webhooks.v1', adminOnly: true },
  { to: '/accounts', label: 'accounts' },
  { to: '/capacity', label: 'capacity' },
  { to: '/forecasts', label: 'forecasts', feature: 'capacity.forecasts.v1', adminOnly: true },
  { to: '/pool-size', label: 'poolSize', feature: 'capacity.poolsize.v1', adminOnly: true },
  { to: '/usage', label: 'usageReview', feature: 'capacity.usagereconciliation.v1', adminOnly: true },
  { to: '/admin', label: 'admin', feature: 'admin.settings.v1', instanceAdmin: true },
  { to: '/signin', label: 'signin' },
] as const satisfies readonly NavLink[];

/** The screens that need a server feature, by address. */
const NEEDS = NAV_LINKS.flatMap((link) => ('feature' in link ? [link] : []));

/** The entry of the screen at `pathname` when it needs a server feature (`/billing`, `/automations/…`). */
export function needOf(
  pathname: string,
): { readonly label: (typeof NAV_LINKS)[number]['label']; readonly feature: FeatureKey } | undefined {
  // The longest address that matches: `/cloud/admin` is its own screen, not a part of `/cloud`.
  return NEEDS.filter((link) => pathname === link.to || pathname.startsWith(`${link.to}/`)).toSorted(
    (a, b) => b.to.length - a.to.length,
  )[0];
}
