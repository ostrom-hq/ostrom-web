// SPDX-License-Identifier: Apache-2.0
import type { McpOAuthDto } from '@gen/api/types.gen';
import { type ReactElement, useId, useState } from 'react';
import { useAnnounced } from '@/shared/capabilities';
import { useEnumLabel } from '@/shared/i18n/enumLabel';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { Banner } from '@/shared/ui/Banner';
import { Button } from '@/shared/ui/Button';
import { SECRET_NAME } from '../model';

export interface OAuthSummaryProps {
  readonly oauth: McpOAuthDto;
  /** The organization's secrets, to pick another client secret from. */
  readonly secretNames: readonly string[];
  /** Present for whoever may change the client secret. */
  readonly onSecret: ((secret: string) => void) | undefined;
  readonly busy: boolean;
}

/**
 * A server's OAuth setup, read only: it is fixed at creation, another setup is another server. Only the secret that
 * holds the client secret changes, by whoever manages the server.
 */
export function OAuthSummary({ oauth, secretNames, onSecret, busy }: OAuthSummaryProps): ReactElement | null {
  const { t } = useTranslation();
  const label = useEnumLabel();
  const announced = useAnnounced('mcp.oauth.v1');
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState('');
  const [tried, setTried] = useState(false);
  const ids = { secret: useId(), list: useId() };
  if (!announced) return null;
  const parts = [
    t('tools.mcp.oauth.read.grant', { grant: label('tools.mcp.oauth.grantName', oauth.grant) }),
    oauth.clientId === undefined || oauth.clientId === null
      ? undefined
      : t('tools.mcp.oauth.read.clientId', { id: oauth.clientId }),
    oauth.clientSecret === undefined || oauth.clientSecret === null
      ? undefined
      : t('tools.mcp.oauth.read.clientSecret', { name: oauth.clientSecret }),
    oauth.scope === undefined || oauth.scope === null
      ? undefined
      : t('tools.mcp.oauth.read.scope', { scope: oauth.scope }),
    oauth.tokenEndpoint === undefined || oauth.tokenEndpoint === null
      ? undefined
      : t('tools.mcp.oauth.read.tokenEndpoint', { url: oauth.tokenEndpoint }),
    oauth.clientAuth === undefined || oauth.clientAuth === null
      ? undefined
      : t('tools.mcp.oauth.read.clientAuth', { method: label('tools.mcp.oauth.authName', oauth.clientAuth) }),
  ];
  const valid = SECRET_NAME.test(secret.trim());
  return (
    <div className="o-stack" role="group" aria-label={t('tools.mcp.oauth.read.title')}>
      <p className="o-row__meta">{parts.filter((part) => part !== undefined).join(' · ')}</p>
      <p className="o-row__meta">{t('tools.mcp.oauth.read.locked')}</p>
      {onSecret === undefined ? null : editing ? (
        <form
          className="o-inline tl-secret"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTried(true);
            if (!valid) return;
            onSecret(secret.trim());
            setEditing(false);
            setSecret('');
            setTried(false);
          }}
        >
          <label htmlFor={ids.secret} className="o-field-label">
            {t('tools.mcp.oauth.secret.pick')}
          </label>
          <input
            id={ids.secret}
            className="o-input o-mono"
            autoComplete="off"
            spellCheck={false}
            list={ids.list}
            value={secret}
            onChange={(event) => {
              setSecret(event.target.value);
            }}
          />
          <datalist id={ids.list}>
            {secretNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <Button type="submit" disabled={busy}>
            {t('tools.mcp.oauth.secret.save')}
          </Button>
          <Button
            onClick={() => {
              setEditing(false);
              setSecret('');
              setTried(false);
            }}
          >
            {t('tools.mcp.oauth.secret.cancel')}
          </Button>
          {tried && !valid ? (
            <Banner tone="warning" tag={t('tools.mcp.add.problemTag')} live>
              {t('tools.mcp.oauth.secret.problem')}
            </Banner>
          ) : null}
        </form>
      ) : (
        <div className="o-inline">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setEditing(true);
            }}
          >
            {t('tools.mcp.oauth.secret.change')}
          </Button>
        </div>
      )}
    </div>
  );
}
