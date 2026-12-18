import { FileUp, Library, LoaderCircle } from 'lucide-react';
import { useRef } from 'react';
import { chatAttachmentKind } from '@/components/generation/attachedImageFile';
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
import styles from './SourcePicker.module.css';

export function SourcePicker({
  sources,
  disabled,
}: {
  sources: LiveSession['sources'];
  disabled: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const count = sources.ids.length;
  const locked = disabled || sources.busy || !sources.ready;
  return (
    <>
      <input
        hidden
        ref={picker}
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
                disabled={disabled || sources.busy}
                aria-label={`Workspace sources (${count} included)`}
                aria-busy={sources.busy}
              >
                {sources.busy ? (
                  <LoaderCircle size={17} className={styles.spinner} />
                ) : (
                  <Library size={17} />
                )}
                {count > 0 && <small>{count}</small>}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>
            {count
              ? sources.choices
                  .filter((item) => item.included)
                  .map((item) => item.title)
                  .join(' · ')
              : 'Workspace sources'}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="top" align="start" className={styles.menu}>
          <DropdownMenuLabel>Workspace sources</DropdownMenuLabel>
          <DropdownMenuItem disabled={locked} onSelect={() => picker.current?.click()}>
            <FileUp size={16} /> Upload source
          </DropdownMenuItem>
          {sources.choices.length > 0 && <DropdownMenuSeparator />}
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
