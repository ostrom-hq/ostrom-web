// SPDX-License-Identifier: Apache-2.0
import type { McpConnectionDto } from '@gen/api/types.gen';
import { type ReactElement, useId } from 'react';
import { useEnumLabel } from '@/shared/i18n/enumLabel';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { formatAbsolute } from '@/shared/lib/time';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { canDisconnect, connectGesture } from '../connections';
import { ConnectionBadge } from './ConnectionState';

export interface ConnectionCardProps {
  readonly connection: McpConnectionDto;
  readonly busy: boolean;
  /** This server's sign-in is being started. */
  readonly working: boolean;
  readonly onConnect: () => void;
  readonly onDisconnect: () => void;
}

/** One OAuth server of the page: its state, whose account it is, and what the person may do about it. */
export function ConnectionCard({
  connection,
  busy,
  working,
  onConnect,
  onDisconnect,
}: ConnectionCardProps): ReactElement {
  const { t, i18n } = useTranslation();
  const label = useEnumLabel();
  const headingId = useId();
  const gesture = connectGesture(connection);
  const when = (iso: string | null | undefined, key: 'expiresAt' | 'connectedAt'): string | undefined =>
    iso === undefined || iso === null
      ? undefined
      : t(`tools.connections.${key}`, { when: formatAbsolute(iso, i18n.language) });
  return (
    <article className="o-card o-stack tl-card" aria-labelledby={headingId}>
      <div className="o-inline">
        <h3 id={headingId} className="tl-name o-mono">
          {connection.server}
        </h3>
        <ConnectionBadge state={connection.state} />
        <Badge>{label('tools.connections.account', connection.account)}</Badge>
        <Badge>{label('tools.connections.grant', connection.grant)}</Badge>
        {connection.personal ? <Badge>{t('tools.connections.personal')}</Badge> : null}
        {connection.assigned ? null : <Badge tone="warning">{t('tools.connections.notAssigned')}</Badge>}
      </div>
      <p className="o-row__meta">
        {[
          connection.scope === undefined || connection.scope === null
            ? undefined
            : t('tools.connections.scope', { scope: connection.scope }),
          connection.requiredScope === undefined || connection.requiredScope === null
            ? undefined
            : t('tools.connections.requiredScope', { scope: connection.requiredScope }),
          when(connection.connectedAt, 'connectedAt'),
          when(connection.expiresAt, 'expiresAt'),
          connection.failure === undefined || connection.failure === null
            ? undefined
            : t('tools.connections.failure', { code: connection.failure }),
        ]
          .filter((part) => part !== undefined)
          .join(' · ')}
      </p>
      {connection.manageable ? null : <p className="o-row__meta">{t('tools.connections.adminConnects')}</p>}
      {gesture === undefined ? null : (
        <div className="o-inline">
          <Button variant="primary" disabled={busy} onClick={onConnect}>
            {working
              ? t('tools.connections.working')
              : gesture === 'connect'
                ? t('tools.connections.connect')
                : t('tools.connections.reconnect')}
          </Button>
          {canDisconnect(connection) ? (
            <ConfirmButton
              label={t('tools.connections.disconnect')}
              confirm={t('tools.connections.disconnectConfirm', { what: connection.server })}
              keep={t('tools.connections.keep')}
              disabled={busy}
              onConfirm={onDisconnect}
            />
          ) : null}
        </div>
      )}
    </article>
  );
}
