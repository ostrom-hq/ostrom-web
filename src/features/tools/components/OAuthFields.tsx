// SPDX-License-Identifier: Apache-2.0
import { type ReactElement, useId } from 'react';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { CLIENT_AUTHS, isClientAuth, isOAuthGrant, OAUTH_GRANTS, type OAuthDraft } from '../model';

export interface OAuthFieldsProps {
  readonly draft: OAuthDraft;
  readonly onChange: (draft: OAuthDraft) => void;
  /** An administrator's team server may be signed in by each member; a personal server is its owner's alone. */
  readonly team: boolean;
  /** The organization's secrets, offered for the client secret; a name can be typed without them. */
  readonly secretNames: readonly string[];
}

/** The optional OAuth part of the server form: how the relay gets tokens instead of a fixed credential. */
export function OAuthFields({ draft, onChange, team, secretNames }: OAuthFieldsProps): ReactElement {
  const { t } = useTranslation();
  const ids = {
    grant: useId(),
    sharing: useId(),
    clientId: useId(),
    clientSecret: useId(),
    secrets: useId(),
    scope: useId(),
    token: useId(),
    auth: useId(),
  };
  const on = draft.grant !== '';
  return (
    <fieldset className="o-stack tl-oauth">
      <legend className="o-field-label">{t('tools.mcp.oauth.title')}</legend>
      <p className="o-row__meta">{t('tools.mcp.oauth.lead')}</p>
      <label htmlFor={ids.grant} className="o-field-label">
        {t('tools.mcp.oauth.grant')}
      </label>
      <select
        id={ids.grant}
        className="o-input"
        value={draft.grant}
        onChange={(event) => {
          const grant = isOAuthGrant(event.target.value) ? event.target.value : '';
          // A service account is one identity for everyone.
          onChange({ ...draft, grant, sharing: grant === 'client_credentials' ? 'shared' : draft.sharing });
        }}
      >
        <option value="">{t('tools.mcp.oauth.none')}</option>
        {OAUTH_GRANTS.map((grant) => (
          <option key={grant} value={grant}>
            {t(`tools.mcp.oauth.grantName.${grant}`)}
          </option>
        ))}
      </select>
      {on ? (
        <>
          {team && draft.grant === 'authorization_code' ? (
            <>
              <label htmlFor={ids.sharing} className="o-field-label">
                {t('tools.mcp.oauth.sharing')}
              </label>
              <select
                id={ids.sharing}
                className="o-input"
                value={draft.sharing}
                onChange={(event) => {
                  onChange({
                    ...draft,
                    sharing: event.target.value === 'per-member' ? 'per-member' : 'shared',
                  });
                }}
              >
                <option value="shared">{t('tools.mcp.oauth.shared')}</option>
                <option value="per-member">{t('tools.mcp.oauth.perMember')}</option>
              </select>
            </>
          ) : null}
          <label htmlFor={ids.clientId} className="o-field-label">
            {t('tools.mcp.oauth.clientId')}
          </label>
          <input
            id={ids.clientId}
            className="o-input o-mono"
            autoComplete="off"
            spellCheck={false}
            value={draft.clientId}
            onChange={(event) => {
              onChange({ ...draft, clientId: event.target.value });
            }}
          />
          <label htmlFor={ids.clientSecret} className="o-field-label">
            {t('tools.mcp.oauth.clientSecret')}
          </label>
          <input
            id={ids.clientSecret}
            className="o-input o-mono"
            autoComplete="off"
            spellCheck={false}
            list={ids.secrets}
            placeholder="LINEAR_CLIENT_SECRET"
            value={draft.clientSecret}
            onChange={(event) => {
              onChange({ ...draft, clientSecret: event.target.value });
            }}
          />
          <datalist id={ids.secrets}>
            {secretNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <label htmlFor={ids.scope} className="o-field-label">
            {t('tools.mcp.oauth.scope')}
          </label>
          <input
            id={ids.scope}
            className="o-input o-mono"
            autoComplete="off"
            spellCheck={false}
            placeholder="read write"
            value={draft.scope}
            onChange={(event) => {
              onChange({ ...draft, scope: event.target.value });
            }}
          />
          {draft.grant === 'client_credentials' ? (
            <>
              <label htmlFor={ids.token} className="o-field-label">
                {t('tools.mcp.oauth.tokenEndpoint')}
              </label>
              <input
                id={ids.token}
                className="o-input o-mono"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={draft.tokenEndpoint}
                onChange={(event) => {
                  onChange({ ...draft, tokenEndpoint: event.target.value });
                }}
              />
            </>
          ) : null}
          <label htmlFor={ids.auth} className="o-field-label">
            {t('tools.mcp.oauth.clientAuth')}
          </label>
          <select
            id={ids.auth}
            className="o-input"
            value={draft.clientAuth}
            onChange={(event) => {
              onChange({ ...draft, clientAuth: isClientAuth(event.target.value) ? event.target.value : '' });
            }}
          >
            <option value="">{t('tools.mcp.oauth.auto')}</option>
            {CLIENT_AUTHS.map((auth) => (
              <option key={auth} value={auth}>
                {t(`tools.mcp.oauth.authName.${auth}`)}
              </option>
            ))}
          </select>
        </>
      ) : null}
    </fieldset>
  );
}
