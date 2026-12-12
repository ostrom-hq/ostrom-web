// SPDX-License-Identifier: Apache-2.0
import { type ReactElement, useId, useState } from 'react';
import { useAnnounced } from '@/shared/capabilities';
import { useTranslation } from '@/shared/i18n/useTranslation';
import { Banner } from '@/shared/ui/Banner';
import { Button } from '@/shared/ui/Button';
import { Section } from '@/shared/ui/Screen';
import { checkServer, NO_OAUTH } from '../model';
import type { McpChangeViewModel } from '../useTools';
import { OAuthFields } from './OAuthFields';

/** A new server is checked as it is typed; the first problem is said before anything is sent. */
export function AddServerForm({
  change,
  team = false,
  secretNames = [],
}: {
  readonly change: McpChangeViewModel;
  /** An administrator's team form: a sign-in may be each member's own. */
  readonly team?: boolean;
  /** The organization's secrets, to pick a client secret from. */
  readonly secretNames?: readonly string[];
}): ReactElement {
  const { t } = useTranslation();
  const oauthOffered = useAnnounced('mcp.oauth.v1');
  const [oauth, setOauth] = useState(NO_OAUTH);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secrets, setSecrets] = useState('');
  const [tried, setTried] = useState(false);
  const ids = { name: useId(), url: useId(), secrets: useId() };
  const checked = checkServer({ name, url, secrets, oauth: oauthOffered ? oauth : NO_OAUTH });
  return (
    <Section label={t('tools.mcp.add.title')}>
      <form
        className="o-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if ('server' in checked)
            change.add(checked.server, () => {
              setName('');
              setUrl('');
              setSecrets('');
              setOauth(NO_OAUTH);
              setTried(false);
            });
        }}
      >
        <label htmlFor={ids.name} className="o-field-label">
          {t('tools.mcp.add.name')}
        </label>
        <input
          id={ids.name}
          className="o-input o-mono"
          autoComplete="off"
          spellCheck={false}
          placeholder="linear"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <label htmlFor={ids.url} className="o-field-label">
          {t('tools.mcp.add.url')}
        </label>
        <input
          id={ids.url}
          className="o-input o-mono"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://mcp.linear.app/sse"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
          }}
        />
        <label htmlFor={ids.secrets} className="o-field-label">
          {t('tools.mcp.add.secrets')}
        </label>
        <input
          id={ids.secrets}
          className="o-input o-mono"
          autoComplete="off"
          spellCheck={false}
          placeholder="LINEAR_TOKEN"
          value={secrets}
          onChange={(event) => {
            setSecrets(event.target.value);
          }}
        />
        {oauthOffered ? (
          <OAuthFields draft={oauth} onChange={setOauth} team={team} secretNames={secretNames} />
        ) : null}
        {tried && 'problem' in checked ? (
          <Banner tone="warning" tag={t('tools.mcp.add.problemTag')} live>
            {t(`tools.mcp.add.problem.${checked.problem}`, { detail: checked.detail ?? '' })}
          </Banner>
        ) : null}
        <div className="o-inline">
          <Button type="submit" disabled={change.pending === true}>
            {change.pending === true ? t('tools.mcp.add.adding') : t('tools.mcp.add.submit')}
          </Button>
        </div>
      </form>
    </Section>
  );
}
