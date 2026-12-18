import { FileUp, LoaderCircle, Paperclip } from 'lucide-react';
import { useRef } from 'react';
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
        disabled={locked}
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
          <DropdownMenuItem
            disabled={uploads.disabled}
            onSelect={() => attachmentPicker.current?.click()}
          >
            <Paperclip size={16} /> Attach to message
          </DropdownMenuItem>
          <DropdownMenuItem disabled={locked} onSelect={() => sourcePicker.current?.click()}>
            <FileUp size={16} /> Add to workspace
          </DropdownMenuItem>
          {sources.choices.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={styles.caption}>Workspace sources</DropdownMenuLabel>
            </>
          )}
          {sources.choices.map((item) => (
            <DropdownMenuCheckboxItem
              key={item.id}
              checked={item.included}
              disabled={locked}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(included) => sources.toggle(item.id, included)}
            >
              <span className={styles.name} title={item.title}>
                {item.title}
              </span>
              {!!item.tokens && <small>{item.tokens} tokens</small>}
            </DropdownMenuCheckboxItem>
          ))}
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
