'use client';
import { ArrowLeft, Undo2 } from 'lucide-react';
import Link from 'next/link';
import type { ComponentProps, ReactNode, Ref } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { SchemaPage } from './SchemaPage';
import s from './SchemaPage.module.css';
import { SchemaSections } from './SchemaSections';

export function SchemaStudioSurface({
  hidden = false,
  dataEditor,
  setup,
  sections,
  empty = false,
  canEditDefinition = false,
  contextLocked = false,
  sourceHref,
  readingHref,
  libraryHref,
  moreRef,
  branchControl,
  blockers,
  status,
  pending = false,
  onEditDefinition,
  onModules,
  onCompose,
  onPublish,
  publishBlocker,
  onUndo,
  canUndo = false,
  onDiscard,
  canDiscard = false,
  onDiscardSaved,
  canDiscardSaved = false,
}: {
  hidden?: boolean;
  canEditDefinition?: boolean;
  dataEditor?: () => ReactNode;
  setup?: ReactNode;
  sections?: Omit<ComponentProps<typeof SchemaSections>, 'children'>;
  blockers?: ReactNode;
  empty?: boolean;
  contextLocked?: boolean;
  sourceHref?: string;
  readingHref?: string;
  libraryHref?: string;
  moreRef?: Ref<HTMLButtonElement>;
  branchControl?: ReactNode;
  status?: ItemStatus;
  pending?: boolean;
  onEditDefinition?: () => void;
  onModules?: () => void;
  onCompose?: () => void;
  onPublish?: () => void;
  publishBlocker?: string;
  onUndo?: () => void;
  canUndo?: boolean;
  onDiscard?: () => void;
  canDiscard?: boolean;
  onDiscardSaved?: () => void;
  canDiscardSaved?: boolean;
}) {
  const editor = setup ?? dataEditor?.();
  // An empty repository has one step, and it is in the page: create or import.
  const started = !setup && !empty;
  return (
    <SchemaPage
      label="Schema editor"
      hidden={hidden}
      status={status}
      branch={branchControl}
      moreRef={moreRef}
      action={
        onUndo &&
        started && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Undo last change"
            title="Undo"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <Undo2 size={16} aria-hidden="true" />
          </Button>
        )
      }
      menu={
        <>
          {libraryHref && (
            <DropdownMenuItem asChild>
              <Link href={libraryHref} prefetch={false}>
                Schema library
              </Link>
            </DropdownMenuItem>
          )}
          {onModules && (
            <DropdownMenuItem disabled={contextLocked && pending} onSelect={onModules}>
              Combine modules…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={!canEditDefinition} onSelect={onEditDefinition}>
            Edit as YAML
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {sections && (
            <>
              <DropdownMenuItem onSelect={() => sections.onSelect('Changes')}>
                Compare changes
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => sections.onSelect('Versions')}>
                History
              </DropdownMenuItem>
            </>
          )}
          {readingHref && (
            <DropdownMenuItem asChild>
              <Link href={readingHref} prefetch={false}>
                Read-only view
              </Link>
            </DropdownMenuItem>
          )}
          {onCompose && (
            <DropdownMenuItem disabled={pending} onSelect={onCompose}>
              Classic workspace
            </DropdownMenuItem>
          )}
          {onPublish && (
            <>
              <DropdownMenuItem onSelect={onPublish} disabled={!!publishBlocker}>
                Publish to public catalog…
              </DropdownMenuItem>
              {publishBlocker && <p className={s.hint}>{publishBlocker}</p>}
            </>
          )}
          {(canDiscard || canDiscardSaved) && <DropdownMenuSeparator />}
          {onDiscard && canDiscard && (
            <DropdownMenuItem className={s.destructive} onSelect={onDiscard}>
              Discard unsaved changes
            </DropdownMenuItem>
          )}
          {onDiscardSaved && canDiscardSaved && (
            <DropdownMenuItem className={s.destructive} onSelect={onDiscardSaved}>
              Discard all schema changes…
            </DropdownMenuItem>
          )}
        </>
      }
    >
      {sourceHref && (
        <Link href={sourceHref} className={s.back}>
          <ArrowLeft size={14} aria-hidden="true" /> Back to source
        </Link>
      )}
      {blockers}
      {sections ? <SchemaSections {...sections}>{editor}</SchemaSections> : editor}
    </SchemaPage>
  );
}
