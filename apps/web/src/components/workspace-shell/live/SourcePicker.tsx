import { FileUp, LoaderCircle, Paperclip, Trash2 } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import {
  CHAT_ATTACHMENT_ACCEPT,
  chatAttachmentKind,
} from '@/components/generation/attachedImageFile';
import {
  DOCUMENT_SOURCE_ACCEPTED_TYPES,
  unsupportedChatMaterialSourceMessage,
} from '@/components/import/documentAcceptTypes';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { LiveSession } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { Uploads } from './ChatAttachments';
import styles from './SourcePicker.module.css';

export function IncludedSources({ sources }: { sources: LiveSession['sources'] }) {
  const selected = sources.choices.filter((source) => source.included);
  if (!selected.length) return null;
  return (
    <details className={styles.selected}>
      <summary>
        Included in this message · {selected.length} reusable{' '}
        {selected.length === 1 ? 'source' : 'sources'}
      </summary>
      <ul>
        {selected.map((item) => (
          <li key={item.id}>{item.title}</li>
        ))}
      </ul>
    </details>
  );
}
export function ComposerFiles({
  uploads,
  sources,
  sourcesDisabled,
}: {
  sources: LiveSession['sources'];
  uploads: Pick<Uploads, 'add' | 'disabled'>;
  sourcesDisabled: boolean;
}) {
  const attachmentPicker = useRef<HTMLInputElement>(null);
  const sourcePicker = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<string>();
  const count = sources.ids.length;
  const locked = sourcesDisabled || sources.busy || !sources.ready;
  const label = count
    ? `Files and sources · ${count} workspace ${count === 1 ? 'source' : 'sources'}`
    : 'Files and sources';
  return (
    <>
      <input
        hidden
        ref={attachmentPicker}
        type="file"
        multiple
        aria-label="Select files"
        accept={CHAT_ATTACHMENT_ACCEPT}
        disabled={uploads.disabled}
        onChange={(event) => {
          const batch = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          void uploads.add(batch);
        }}
      />
      <input
        hidden
        ref={sourcePicker}
        type="file"
        aria-label="Upload source material"
        accept={DOCUMENT_SOURCE_ACCEPTED_TYPES}
        disabled={locked || !sources.canUpload}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file || locked) return;
          const problem =
            unsupportedChatMaterialSourceMessage(file) ??
            (chatAttachmentKind(file) !== 'file' ? 'Choose a document.' : '');
          sources.report(problem);
          if (!problem) sources.uploadSource(file);
        }}
      />
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) sources.open();
        }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={styles.trigger}
                disabled={uploads.disabled && locked}
                aria-label={label}
                aria-busy={sources.busy}
              >
                {sources.busy ? (
                  <LoaderCircle size={17} className={styles.spinner} />
                ) : (
                  <Paperclip size={17} />
                )}
                {count > 0 && <small>{count}</small>}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="top" align="start" className={styles.menu}>
          <DropdownMenuLabel className={styles.caption}>This message only</DropdownMenuLabel>
          <DropdownMenuItem
            disabled={uploads.disabled}
            onSelect={() => attachmentPicker.current?.click()}
          >
            <Paperclip size={16} /> Attach to message
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className={styles.caption}>
            {sources.canUpload ? 'Reusable sources' : 'Prepare a draft to add sources'}
          </DropdownMenuLabel>
          <DropdownMenuItem
            disabled={locked || !sources.canUpload}
            onSelect={() => sourcePicker.current?.click()}
          >
            <FileUp size={16} /> Add to workspace
          </DropdownMenuItem>
          {sources.choices.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={styles.caption}>
                Selections carry over to other chats in this project.
              </DropdownMenuLabel>
            </>
          )}
          {sources.choices.map((item) =>
            removing === item.id ? (
              <Fragment key={item.id}>
                <DropdownMenuLabel className={styles.caption}>
                  Remove {item.title}? It leaves the list for everyone in this project. Changes that
                  came from it still show it.
                </DropdownMenuLabel>
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    setRemoving(undefined);
                  }}
                >
                  Keep
                </DropdownMenuItem>
                <DropdownMenuItem
                  className={styles.destructive}
                  disabled={locked}
                  onSelect={(event) => {
                    event.preventDefault();
                    setRemoving(undefined);
                    sources.removeSource(item.id);
                  }}
                >
                  <Trash2 size={16} /> Remove source
                </DropdownMenuItem>
              </Fragment>
            ) : (
              <div key={item.id} className={styles.source}>
                <DropdownMenuCheckboxItem
                  checked={item.included}
                  disabled={locked || !sources.canUpload}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={(included) => sources.toggle(item.id, included)}
                >
                  <span className={styles.name} title={item.title}>
                    {item.title}
                  </span>
                  {item.attached ? (
                    <small>In draft</small>
                  ) : (
                    !!item.tokens && <small>{item.tokens} tokens</small>
                  )}
                </DropdownMenuCheckboxItem>
                {item.unused && (
                  <DropdownMenuItem
                    aria-label={`Remove ${item.title}`}
                    disabled={locked}
                    onSelect={(event) => {
                      event.preventDefault();
                      setRemoving(item.id);
                    }}
                  >
                    <Trash2 size={16} />
                  </DropdownMenuItem>
                )}
              </div>
            )
          )}
          {sources.loading && <DropdownMenuLabel>Loading sources…</DropdownMenuLabel>}
          {(sources.loadError || sources.inventoryError) && (
            <DropdownMenuItem onSelect={() => sources.retry()}>
              Retry loading sources
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
