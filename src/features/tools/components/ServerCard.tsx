// SPDX-License-Identifier: Apache-2.0
import type { McpOAuthDto, McpServerDto } from '@gen/api/types.gen';
import { type ReactElement, type ReactNode, useId } from 'react';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { ConfirmButton } from '@/shared/ui/ConfirmButton';
import { isTransport } from '../model';
import { ConnectionLine } from './ConnectionState';
import { HostedState } from './HostedState';
import { OAuthSummary } from './OAuthSummary';

export interface ServerCardProps {
  readonly server: McpServerDto;
  readonly calls: number;
  /** Secrets the server needs and the organization does not have. */
  readonly missing: readonly string[];
  readonly busy: boolean;
  /** Present when the viewer manages the servers. */
  readonly actions:
    | {
        readonly toggle: () => void;
        readonly remove: () => void;
        /** Another secret holds the OAuth client secret: the one part of the OAuth setup that changes. */
        readonly changeClientSecret: (oauth: McpOAuthDto, secret: string) => void;
      }
    | undefined;
  /** The organization's secrets, to pick an OAuth client secret from. */
  readonly secretNames?: readonly string[];
  /** Who may use it and its argument policies, for the people who manage them. */
  readonly children?: ReactNode;
}

export function ServerCard({
  server,
  calls,
  missing,
  busy,
  actions,
  secretNames = [],
  children,
}: ServerCardProps): ReactElement {
  const { t } = useTranslation();
  const headingId = useId();
  const tools = server.tools ?? [];
  const oauth = server.oauth ?? undefined;
  return (
    <article className="o-card o-stack tl-card" aria-labelledby={headingId}>
      <div className="o-inline">
        <h3 id={headingId} className="tl-name o-mono">
          {server.name}
        </h3>
        <Badge tone={server.enabled === true ? 'success' : 'neutral'}>
          {server.enabled === true ? t('tools.mcp.on') : t('tools.mcp.off')}
        </Badge>
        <Badge>
          {isTransport(server.transport) ? t(`tools.mcp.transport.${server.transport}`) : server.transport}
        </Badge>
        {server.state === undefined || server.state === null ? null : (
          <HostedState state={server.state} failure={server.failure} />
        )}
      </div>
      <p className="o-row__meta o-mono tl-url">{server.url}</p>
      <p className="o-row__meta">
        {[
          t('tools.scope', { scope: server.scope }),
          t('tools.mcp.calls', { count: calls }),
          tools.length === 0 ? undefined : t('tools.mcp.tools', { list: tools.join(', ') }),
          server.secretNames === undefined || server.secretNames.length === 0
            ? t('tools.mcp.noSecret')
            : t('tools.mcp.uses', { list: server.secretNames.join(', ') }),
        ]
          .filter((part) => part !== undefined)
          .join(' · ')}
      </p>
      {oauth === undefined ? null : (
        <OAuthSummary
          oauth={oauth}
          secretNames={secretNames}
          busy={busy}
          onSecret={
            actions === undefined
              ? undefined
              : (secret) => {
                  actions.changeClientSecret(oauth, secret);
                }
          }
        />
      )}
      <ConnectionLine state={server.connection ?? server.authorization} />
      {missing.length === 0 ? null : (
        <p className="tl-missing">
          {t('tools.mcp.missing', { list: missing.join(', '), count: missing.length })}
        </p>
      )}
      {actions === undefined ? null : (
        <div className="o-inline">
          <Button disabled={busy} onClick={actions.toggle}>
            {server.enabled === true ? t('tools.mcp.turnOff') : t('tools.mcp.turnOn')}
          </Button>
          <ConfirmButton
            label={t('tools.remove.ask')}
            confirm={t('tools.remove.confirm', { what: server.name })}
            keep={t('tools.remove.keep')}
            disabled={busy}
            onConfirm={actions.remove}
          />
        </div>
      )}
      {children}
    </article>
  );
}
