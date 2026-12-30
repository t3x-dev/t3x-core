import { Check, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { canProposeTo, codexCommand, supportsCodex } from '@/domain/mcpDelegation';
import { useAppConnections, useConnectedApps } from '@/hooks/access/useMcpDelegations';
import { useClipboard } from '@/hooks/shared/useClipboard';

const APPS = [
  { id: 'claude', name: 'Claude', is: /claude/i },
  { id: 'codex', name: 'Codex', is: /codex/i },
] as const;
type AppId = (typeof APPS)[number]['id'];

/** Design the page with a person's own Claude or Codex: connect it once, then send one request. */
export function DesignRequest({ projectId, request }: { projectId: string; request: string }) {
  const connections = useAppConnections();
  const { data } = useConnectedApps();
  const [steps, setSteps] = useState<AppId | null>(null);
  const url = connections?.resourceUrl;
  const command = url && connections.clients.some(supportsCodex) ? codexCommand(url) : null;
  const connected = (is: RegExp) =>
    data?.apps.some((app) => is.test(app.clientName) && canProposeTo(app, projectId));
  const offered = APPS.filter(({ id, is }) =>
    id === 'codex' ? command : url && connections.clients.some(({ name }) => is.test(name))
  );
  const open = offered.find(({ id, is }) => id === steps && !connected(is))?.id;

  return (
    <section aria-label="Design this page" className="grid gap-3">
      <p className="text-sm font-medium">Design this page with your own AI</p>
      {offered.length ? (
        <div className="flex flex-wrap gap-2">
          {offered.map(({ id, name, is }) =>
            connected(is) ? (
              <span key={id} className="flex h-9 items-center gap-2 text-sm">
                <Check aria-hidden="true" size={16} /> {name} connected
              </span>
            ) : (
              <Button
                key={id}
                type="button"
                variant="outline"
                aria-expanded={open === id}
                onClick={() => setSteps(open === id ? null : id)}
              >
                Connect {name}
              </Button>
            )
          )}
        </div>
      ) : null}
      {open ? (
        <ol className="grid list-decimal gap-3 pl-5 text-sm">
          {open === 'claude' ? (
            <>
              <li>
                Open{' '}
                <a
                  href="https://claude.ai/customize/connectors"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  Claude’s connectors <ExternalLink aria-hidden="true" size={14} />
                </a>
                , then choose Add and Add custom connector.
              </li>
              <li className="min-w-0">
                Paste this address. <CopyLine code label="server address" value={url ?? ''} />
              </li>
            </>
          ) : (
            <li className="min-w-0">
              Run this in a terminal. <CopyLine code label="Codex command" value={command ?? ''} />
            </li>
          )}
          <li>When T3X opens, choose this project and let the app write State.</li>
        </ol>
      ) : null}
      <div className="text-sm">
        <p className="text-xs text-[var(--text-secondary)]">
          {offered.length ? 'Once connected, send it this:' : 'Send this to an app that uses T3X:'}
        </p>
        <CopyLine label="request" value={request} />
      </div>
      <p className="text-xs text-[var(--text-secondary)]">The design will wait here for you.</p>
    </section>
  );
}

function CopyLine({
  label,
  value,
  code = false,
}: {
  label: string;
  value: string;
  code?: boolean;
}) {
  const { copy } = useClipboard();
  const [copied, setCopied] = useState<boolean>();
  return (
    <div className="mt-1 rounded-[var(--radius-md)] border border-[var(--stroke-default)] py-1 pr-1 pl-3">
      <div className="flex items-start gap-1">
        <span
          dir="ltr"
          className={`min-w-0 flex-1 py-1.5 break-words select-all ${code ? 'font-mono text-xs leading-5' : 'text-sm'}`}
        >
          {value}
        </span>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Copy ${label}`}
          onClick={async () => setCopied(await copy(value))}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
      </div>
      {copied ? <output className="sr-only">Copied.</output> : null}
      {copied === false ? (
        <p role="alert" className="pb-1 text-xs">
          Select the text and copy it.
        </p>
      ) : null}
    </div>
  );
}
