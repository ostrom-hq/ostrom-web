// SPDX-License-Identifier: Apache-2.0
import type { ReactElement } from 'react';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { managesMembers } from '@/shared/org/roles';
import { WithOrg } from '@/shared/org/WithOrg';
import { Banner } from '@/shared/ui/Banner';
import { Button } from '@/shared/ui/Button';
import { CopyField } from '@/shared/ui/CopyField';
import { FailureText } from '@/shared/ui/FailureText';
import { LoadState, Screen, Section } from '@/shared/ui/Screen';
import { ConnectionCard } from '../components/ConnectionCard';
import { useConnectionsOutcome, useMcpConnect, useMcpConnections } from '../useMcpConnections';
import './tools.css';

/** The OAuth servers the person connects, and the shared ones an administrator connects; where a sign-in lands. */
export function ConnectionsScreen(): ReactElement {
  const { t } = useTranslation();
  return (
    <WithOrg title={t('tools.connections.title')}>
      {(org, role) => <Connections key={org.id} canManage={managesMembers(role)} />}
    </WithOrg>
  );
}

function Connections({ canManage }: { readonly canManage: boolean }): ReactElement {
  const { t } = useTranslation();
  const outcome = useConnectionsOutcome();
  const view = useMcpConnections();
  const act = useMcpConnect();
  return (
    <Screen title={t('tools.connections.title')} lead={t('tools.connections.lead')}>
      {outcome.connected === undefined ? null : (
        <Banner tone="info" tag={t('tools.connections.back.connectedTag')} live>
          {t('tools.connections.back.connected', { server: outcome.connected })}
        </Banner>
      )}
      {outcome.error === undefined ? null : (
        <Banner tone="warning" tag={t('tools.connections.back.errorTag')} live>
          {t(`tools.connections.back.error.${outcome.error}`)}
        </Banner>
      )}
      {act.failure === undefined ? null : (
        <Banner tone="danger" tag={t('tools.connections.errorTag')} live>
          <FailureText failure={act.failure} />
        </Banner>
      )}
      {act.refused ? (
        <Banner tone="danger" tag={t('tools.connections.errorTag')} live>
          {t('tools.connections.leave.refused')}
        </Banner>
      ) : null}
      {act.signIn === undefined ? null : (
        <Banner tone="info" tag={t('tools.connections.leave.tag')}>
          {t('tools.connections.leave.body', { server: act.signIn.server, host: act.signIn.host })}{' '}
          <span className="o-inline">
            <Button variant="primary" onClick={act.signIn.proceed}>
              {t('tools.connections.leave.go', { host: act.signIn.host })}
            </Button>
            <Button onClick={act.cancel}>{t('tools.connections.leave.cancel')}</Button>
          </span>
        </Banner>
      )}
      {canManage && view.redirectUri !== undefined ? (
        <Section label={t('tools.connections.redirect.title')}>
          <p className="o-screen__lead">{t('tools.connections.redirect.lead')}</p>
          <CopyField label={t('tools.connections.redirect.label')} value={view.redirectUri} />
        </Section>
      ) : null}
      <LoadState data={view.connections} failure={view.failure}>
        {(connections) =>
          connections.length === 0 ? (
            <p className="o-empty">{t('tools.connections.empty')}</p>
          ) : (
            <div className="o-stack">
              {connections.map((connection) => (
                <ConnectionCard
                  key={connection.server}
                  connection={connection}
                  busy={act.pending !== undefined || act.signIn !== undefined}
                  working={act.starting === connection.server}
                  onConnect={() => {
                    act.connect(connection.server);
                  }}
                  onDisconnect={() => {
                    act.disconnect(connection.server);
                  }}
                />
              ))}
            </div>
          )
        }
      </LoadState>
    </Screen>
  );
}
