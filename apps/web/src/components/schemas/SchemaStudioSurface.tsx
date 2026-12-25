'use client';
import type { StudioPreview } from '@t3x-dev/api-client';
import { ArrowUpRight, Braces, ChevronDown, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SchemaSections } from './SchemaSections';
import s from './SchemaStudioExperience.module.css';
import { SchemaToolbarSlot } from './SchemaToolbarSlot';

export function SchemaStudioSurface({
  navigation,
  sourceTools,
  hidden = false,
  dataEditor,
  setup,
  sections,
  editorInvalid = false,
  onLocateError,
  canEditDefinition = false,
  contextLocked = false,
  sourceHref,
  branchControl,
  draftStatus,
  saveStatus,
  pending = false,
  loading = false,
  data,
  onEditDefinition,
  onCompose,
  classic = false,
  onPublish,
  publishBlocker,
  onReview,
  onSave,
  canSave = false,
  onInspect,
  canReview = false,
  adoptsSchema = false,
  onUndo,
  canUndo = false,
  onRules,
  canOpenRules = false,
  onDiscard,
  canDiscard = false,
  onDiscardSaved,
  canDiscardSaved = false,
}: {
  navigation?: ReactNode;
  sourceTools?: ReactNode;
  hidden?: boolean;
  editorInvalid?: boolean;
  onLocateError?: () => void;
  canEditDefinition?: boolean;
  dataEditor?: () => ReactNode;
  setup?: ReactNode;
  sections?: Omit<ComponentProps<typeof SchemaSections>, 'children'>;
  contextLocked?: boolean;
  sourceHref?: string;
  branchControl?: ReactNode;
  draftStatus?: string;
  saveStatus?: string;
  pending?: boolean;
  loading?: boolean;
  data?: StudioPreview;
  onEditDefinition?: () => void;
  onCompose?: () => void;
  classic?: boolean;
  onPublish?: () => void;
  publishBlocker?: string;
  onReview?: () => void;
  onSave?: () => void;
  canSave?: boolean;
  onInspect?: () => void;
  canReview?: boolean;
  adoptsSchema?: boolean;
  onUndo?: () => void;
  canUndo?: boolean;
  onRules?: () => void;
  canOpenRules?: boolean;
  onDiscard?: () => void;
  canDiscard?: boolean;
  onDiscardSaved?: () => void;
  canDiscardSaved?: boolean;
}) {
  const fieldHint = useId();
  const canvas = (
    <section aria-label="Schema definition" className={s.canvas} data-setup={!!setup || undefined}>
      <div className={s.dataEditor}>{setup ?? dataEditor?.()}</div>
    </section>
  );
  const bindingOnly =
    !editorInvalid &&
    !contextLocked &&
    adoptsSchema &&
    data?.impact?.status === 'safe' &&
    data.impact.content.ready === true &&
    data.impact.items?.every((item) => item.affectedPaths.length === 0);
  return (
    <main
      aria-label="Schema editor"
      className={s.app}
      style={hidden ? { display: 'none' } : undefined}
    >
      {!hidden ? (
        <SchemaToolbarSlot>
          <div
            className={s.tool}
            style={hidden ? { display: 'none' } : undefined}
            role="toolbar"
            aria-label="Studio controls"
          >
            {navigation}
            <div className={s.heading}>
              <span className={s.schemaIcon}>
                <Braces size={18} aria-hidden="true" />
              </span>
              <div className={s.headingContent}>
                <h1>{sections ? 'Schema Studio' : 'Schema'}</h1>
                <div className={s.workspaceContext}>
                  {branchControl}
                  {draftStatus ? (
                    <output className={s.draftStatus}>
                      {draftStatus}
                      {bindingOnly ? ' · No content migration expected' : ''}
                    </output>
                  ) : null}
                </div>
              </div>
            </div>
            <div className={s.toolbarActions}>
              {sourceTools && (
                <fieldset className={s.sourceTools} aria-label="Schema sources">
                  {sourceTools}
                </fieldset>
              )}
              <fieldset className={s.editingTools} aria-label="Schema editing tools">
                {onUndo ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Undo last change"
                    disabled={!canUndo}
                    onClick={onUndo}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </Button>
                ) : null}
                {saveStatus ? (
                  <output title={saveStatus} className={editorInvalid ? s.invalid : s.draftStatus}>
                    {saveStatus}
                  </output>
                ) : null}
                {editorInvalid && onLocateError ? (
                  <Button
                    className={s.locateError}
                    variant="ghost"
                    size="sm"
                    onClick={onLocateError}
                  >
                    {sections?.invalidArea === 'Relations'
                      ? 'Find relationship error'
                      : sections?.invalidArea === 'Rules'
                        ? 'Find rule error'
                        : 'Find field error'}
                  </Button>
                ) : null}
              </fieldset>
              <fieldset aria-label="Schema next steps" className={s.saveGroup}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="canvas-outline"
                      size="sm"
                      disabled={!onCompose || pending}
                      onClick={onCompose}
                    >
                      {classic ? 'Classic workspace' : 'Workspace'}{' '}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Continue editing content in this workspace.</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex" tabIndex={editorInvalid ? 0 : undefined}>
                      <Button
                        className={s.reviewButton}
                        size="sm"
                        disabled={!canReview}
                        onClick={onReview}
                      >
                        {adoptsSchema ? 'Preview candidate adoption' : 'Review changes'}
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    {editorInvalid
                      ? 'Fix the highlighted fields before review.'
                      : adoptsSchema
                        ? 'Check any required content changes before applying the schema.'
                        : 'Inspect the fixed changes and checks for this Draft.'}
                  </TooltipContent>
                </Tooltip>
              </fieldset>
              {sourceHref ? (
                <Link href={sourceHref} className={s.navLink}>
                  Back to source <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="canvas-outline" size="sm" aria-label="More schema actions">
                    More <ChevronDown size={14} aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className={s.moreMenu}>
                  <DropdownMenuItem
                    aria-describedby={editorInvalid ? fieldHint : undefined}
                    disabled={!canEditDefinition}
                    onSelect={onEditDefinition}
                  >
                    View draft YAML
                  </DropdownMenuItem>
                  {editorInvalid ? (
                    <p id={fieldHint} className={s.menuHint}>
                      Fix field errors before opening YAML.
                    </p>
                  ) : null}
                  <DropdownMenuItem disabled={!canSave} onSelect={onSave}>
                    Save now
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {onRules ? (
                    <DropdownMenuGroup aria-label="Schema settings">
                      <DropdownMenuLabel className={s.menuLabel}>Schema settings</DropdownMenuLabel>
                      <DropdownMenuItem disabled={!canOpenRules} onSelect={onRules}>
                        {sections ? 'Rules…' : 'Relationships & rules…'}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  ) : null}
                  {onInspect || onPublish ? (
                    <>
                      {onRules ? <DropdownMenuSeparator /> : null}
                      <DropdownMenuGroup aria-label="Check and publish">
                        <DropdownMenuLabel className={s.menuLabel}>
                          Check & publish
                        </DropdownMenuLabel>
                        {onInspect ? (
                          <DropdownMenuItem
                            onSelect={onInspect}
                            title="Open schema checks and affected content in Workspace Review."
                            disabled={!data || contextLocked || pending}
                          >
                            View checks and impact <ArrowUpRight size={14} aria-hidden="true" />
                          </DropdownMenuItem>
                        ) : null}
                        {onPublish ? (
                          <>
                            <DropdownMenuItem onSelect={onPublish} disabled={!!publishBlocker}>
                              Publish to public catalog…
                            </DropdownMenuItem>
                            {publishBlocker ? <p className={s.menuHint}>{publishBlocker}</p> : null}
                          </>
                        ) : null}
                      </DropdownMenuGroup>
                    </>
                  ) : null}
                  {onDiscard || onDiscardSaved ? (
                    <>
                      {onRules || onInspect || onPublish ? <DropdownMenuSeparator /> : null}
                      <DropdownMenuGroup aria-label="Discard changes">
                        <DropdownMenuLabel className={s.menuLabel}>
                          Discard changes
                        </DropdownMenuLabel>
                        {onDiscard ? (
                          <DropdownMenuItem
                            className={s.destructiveAction}
                            disabled={!canDiscard}
                            onSelect={onDiscard}
                          >
                            Discard all unsaved changes
                          </DropdownMenuItem>
                        ) : null}
                        {onDiscardSaved ? (
                          <DropdownMenuItem
                            className={s.destructiveAction}
                            disabled={!canDiscardSaved}
                            onSelect={onDiscardSaved}
                          >
                            Discard saved Schema draft…
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuGroup>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </SchemaToolbarSlot>
      ) : null}
      {loading ? <output className={s.feedback}>Loading candidates…</output> : null}
      <div className={s.body}>
        {sections ? <SchemaSections {...sections}>{canvas}</SchemaSections> : canvas}
      </div>
    </main>
  );
}
