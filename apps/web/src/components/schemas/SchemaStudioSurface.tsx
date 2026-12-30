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
  numbers,
  empty = false,
  editorInvalid = false,
  onLocateError,
  canEditDefinition = false,
  contextLocked = false,
  sourceHref,
  readingHref,
  libraryHref,
  moreRef,
  branchControl,
  blockers,
  proposals,
  status,
  saveStatus,
  pending = false,
  onEditDefinition,
  onModules,
  onCompose,
  classic = false,
  onPublish,
  publishBlocker,
  onReview,
  onSave,
  canSave = false,
  canReview = false,
  onUndo,
  canUndo = false,
  onDiscard,
  canDiscard = false,
  onDiscardSaved,
  canDiscardSaved = false,
}: {
  hidden?: boolean;
  editorInvalid?: boolean;
  onLocateError?: () => void;
  canEditDefinition?: boolean;
  dataEditor?: () => ReactNode;
  setup?: ReactNode;
  sections?: Omit<ComponentProps<typeof SchemaSections>, 'children'>;
  numbers?: ComponentProps<typeof SchemaPage>['numbers'];
  blockers?: ReactNode;
  /** What a chat proposed, above the fields it would change. */
  proposals?: ReactNode;
  empty?: boolean;
  contextLocked?: boolean;
  sourceHref?: string;
  readingHref?: string;
  libraryHref?: string;
  moreRef?: Ref<HTMLButtonElement>;
  branchControl?: ReactNode;
  status?: ItemStatus;
  saveStatus?: string;
  pending?: boolean;
  onEditDefinition?: () => void;
  onModules?: () => void;
  onCompose?: () => void;
  classic?: boolean;
  onPublish?: () => void;
  publishBlocker?: string;
  onReview?: () => void;
  onSave?: () => void;
  canSave?: boolean;
  canReview?: boolean;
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
      numbers={setup ? undefined : numbers}
      moreRef={moreRef}
      action={
        <>
          {saveStatus && (
            <output className={s.saved} data-tone={editorInvalid ? 'error' : undefined}>
              {saveStatus}
            </output>
          )}
          {editorInvalid && onLocateError && (
            <Button variant="canvas-outline" size="sm" onClick={onLocateError}>
              Show the error
            </Button>
          )}
          {onUndo && started && (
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
          )}
          {started && (
            <Button
              size="sm"
              disabled={!canReview}
              title={editorInvalid ? 'Fix the marked fields first.' : undefined}
              onClick={onReview}
            >
              Review changes
            </Button>
          )}
        </>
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
          <DropdownMenuItem disabled={!onCompose || pending} onSelect={onCompose}>
            {classic ? 'Classic workspace' : 'Open workspace'}
          </DropdownMenuItem>
          {onPublish && (
            <>
              <DropdownMenuItem onSelect={onPublish} disabled={!!publishBlocker}>
                Publish to public catalog…
              </DropdownMenuItem>
              {publishBlocker && <p className={s.hint}>{publishBlocker}</p>}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!canSave} onSelect={onSave}>
            Save now
          </DropdownMenuItem>
          {onDiscard && (
            <DropdownMenuItem className={s.destructive} disabled={!canDiscard} onSelect={onDiscard}>
              Discard unsaved changes
            </DropdownMenuItem>
          )}
          {onDiscardSaved && (
            <DropdownMenuItem
              className={s.destructive}
              disabled={!canDiscardSaved}
              onSelect={onDiscardSaved}
            >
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
      {proposals}
      {sections ? <SchemaSections {...sections}>{editor}</SchemaSections> : editor}
    </SchemaPage>
  );
}
