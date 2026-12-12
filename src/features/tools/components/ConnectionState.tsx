// SPDX-License-Identifier: Apache-2.0
import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { useAnnounced } from '@/shared/capabilities';
import { useEnumLabel } from '@/shared/i18n/enumLabel';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { Badge } from '@/shared/ui/Badge';
import { connectionTone } from '../connections';

/** A connection's state as a badge; a state this console does not know is shown as the server wrote it. */
export function ConnectionBadge({ state }: { readonly state: string }): ReactElement {
  const label = useEnumLabel();
  return <Badge tone={connectionTone(state)}>{label('tools.connections.state', state)}</Badge>;
}

/**
 * Where a server list says an OAuth server stands (`connection` in an administrator's list, `authorization` in a
 * member's, `connection` on an assignment), with the way to the connections page. Nothing on a server that does not
 * announce OAuth.
 */
export function ConnectionLine({
  state,
}: {
  readonly state: string | null | undefined;
}): ReactElement | null {
  const { t } = useTranslation();
  const announced = useAnnounced('mcp.oauth.v1');
  if (!announced || state === undefined || state === null) return null;
  return (
    <span className="o-inline">
      <span className="o-row__meta">{t('tools.mcp.oauth.state')}</span>
      <ConnectionBadge state={state} />
      <Link to="/mcp/connections">{t('tools.mcp.oauth.connectLink')}</Link>
    </span>
  );
}
