'use client';

import { Check, Copy, Terminal } from 'lucide-react';
import { useState } from 'react';
import { type ConnectionChoices, supportsCodex } from '@/domain/mcpDelegation';
import { useClipboard } from '@/hooks/shared/useClipboard';
import s from './AgentAccessDemo.module.css';

function CopyValue({ label, value }: { label: string; value: string }) {
  const { copy } = useClipboard();
  const [copied, setCopied] = useState<boolean>();
  return (
    <div>
      <div className={s.copyRow}>
        <code dir="ltr">{value}</code>
        <button
          type="button"
          aria-label={`Copy ${label}`}
          className={s.secondary}
          onClick={async () => setCopied(await copy(value))}
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {copied === false && (
        <p className={s.statusText} role="alert">
          Select the text and copy it manually.
        </p>
      )}
    </div>
  );
}

/** Only offer the CLI command when this server accepts Codex's native callback. */
export function ServerSetup({
  url,
  clients,
  saved = false,
}: {
  url: string;
  clients: ConnectionChoices['clients'];
  saved?: boolean;
}) {
  const codex = clients.some(supportsCodex);
  const [cli, setCli] = useState(saved && codex);
  // Do not interpolate anything other than a canonical MCP endpoint into a shell command.
  const canUseCli = codex && /^https?:\/\/(?:[A-Za-z0-9.-]+|\[::1\])(?::\d+)?\/mcp$/.test(url);
  const showCli = cli && canUseCli;
  return (
    <section className={s.setup} aria-label="MCP server setup">
      <div className={s.setupHeader}>
        <strong>{showCli ? 'Add the server in Codex' : 'MCP server URL'}</strong>
        {canUseCli && (
          <button type="button" className={s.switchSetup} onClick={() => setCli(!cli)}>
            {!showCli && <Terminal size={16} aria-hidden />}
            {showCli ? 'Show server URL' : 'Use Codex CLI'}
          </button>
        )}
      </div>
      {showCli ? (
        <>
          <CopyValue
            key="codex"
            label="Codex command"
            value={`codex mcp add t3x-remote --url ${url}`}
          />
          <p>
            Already added it? Run <code>codex mcp login t3x-remote</code> with the name you used.
          </p>
        </>
      ) : (
        <>
          <CopyValue key="url" label="server URL" value={url} />
          <p>Paste this URL into your app’s MCP settings and start OAuth sign-in.</p>
        </>
      )}
      {!saved && <p>Choose projects and permissions when T3X opens in your browser.</p>}
      {!showCli && (
        <details className={s.registration}>
          <summary>Advanced OAuth settings</summary>
          <p>
            Use a public client with PKCE. Leave the client secret empty. For a read-only test,
            request <code>repository:read</code>.
          </p>
          <dl>
            {clients.map((client) => (
              <div key={client.id}>
                <dt>{client.name}</dt>
                <dd>
                  {client.cimd ? (
                    'Client ID metadata (CIMD)'
                  ) : (
                    <>
                      Pre-registered ID <code>{client.id}</code>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
