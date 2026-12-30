import { Check, Copy, ExternalLink, MessageSquareText, Plug } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { canProposeTo, codexCommand, supportsCodex } from '@/domain/mcpDelegation';
import { useAppConnections, useConnectedApps } from '@/hooks/access/useMcpDelegations';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { CopyAction, RowAction, ShareCard, ShareRow } from './ShareRow';

const APPS = [
  { id: 'claude', name: 'Claude', is: /claude/i },
  { id: 'codex', name: 'Codex', is: /codex/i },
] as const;

/** Design the page with a person's own Claude or Codex: connect it once, then send one request. */
export function DesignRequest({
  projectId,
  request,
  first,
  open,
  onToggle,
}: {
  projectId: string;
  request: string;
  /** This page has no design yet. */
  first: boolean;
  open: string | null;
  onToggle: (row: string) => void;
}) {
  const connections = useAppConnections();
  const { data, error } = useConnectedApps();
  // Wait, so that one row does not turn into others while a person reads it.
  if (connections === undefined || (!data && !error)) return null;
  const url = connections?.resourceUrl;
  const command = url && connections.clients.some(supportsCodex) ? codexCommand(url) : null;
  const offered = APPS.filter(({ id, is }) =>
    id === 'codex' ? command : url && connections.clients.some(({ name }) => is.test(name))
  );
  const send = (
    <>
      <CopyLine label="request" value={request} />
      <p className="text-xs text-[var(--text-secondary)]">The design will wait here for you.</p>
    </>
  );
  const copyRequest = (row: string) => (
    <CopyAction
      label="Copy request"
      name="Copy request"
      value={request}
      onFail={() => open !== row && onToggle(row)}
    />
  );

  return (
    <ShareCard title={first ? 'Get a designed page' : 'Get a new design'}>
      {offered.length ? (
        offered.map(({ id, name, is }) => {
          const connected = data?.apps.some(
            (app) => is.test(app.clientName) && canProposeTo(app, projectId)
          );
          return (
            <ShareRow
              key={id}
              icon={Plug}
              name={name}
              brief={connected ? 'Connected' : 'Uses your own account'}
              action={
                connected ? (
                  copyRequest(id)
                ) : (
                  <RowAction aria-label={`Connect ${name}`} onClick={() => onToggle(id)}>
                    Connect
                  </RowAction>
                )
              }
              open={open === id}
              onToggle={() => onToggle(id)}
            >
              {connected ? (
                <>
                  <p>Send {name} this request.</p>
                  {send}
                </>
              ) : (
                <ol className="grid list-decimal gap-3 pl-4 text-sm">
                  {id === 'claude' ? (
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
                        Paste this address.
                        <CopyLine code label="server address" value={url ?? ''} />
                      </li>
                    </>
                  ) : (
                    <li className="min-w-0">
                      Run this in a terminal.
                      <CopyLine code label="Codex command" value={command ?? ''} />
                    </li>
                  )}
                  <li>When T3X opens, choose this project and let the app write State.</li>
                  <li className="min-w-0">Send this request. {send}</li>
                </ol>
              )}
            </ShareRow>
          );
        })
      ) : (
        <ShareRow
          icon={MessageSquareText}
          name="Your own AI"
          brief="Send it to an app that uses T3X"
          action={copyRequest('app')}
          open={open === 'app'}
          onToggle={() => onToggle('app')}
        >
          {send}
        </ShareRow>
      )}
    </ShareCard>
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
          aria-label={`Copy this ${label}`}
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
