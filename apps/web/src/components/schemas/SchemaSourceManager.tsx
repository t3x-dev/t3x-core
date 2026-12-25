'use client';

import type { AddStudioCandidate, StudioCandidate } from '@t3x-dev/api-client';
import { MoreHorizontal, Plus } from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { SchemaSourceImport } from './SchemaSourceImport';
import s from './SchemaSourceManager.module.css';

type SourceOption = { id: string; title: string; source: string; candidate?: StudioCandidate };

export function SchemaSourceManager({
  open,
  onOpenChange,
  projectId,
  returnFocusRef,
  workspaceLabel,
  modules,
  selection,
  onRemove,
  removalBlockers,
  pending,
  loading,
  error,
  onCombine,
  combineDisabledReason,
  composition,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
  workspaceLabel?: string;
  modules: SourceOption[];
  selection: string[];
  onRemove: (id: string) => void;
  removalBlockers: Record<string, string>;
  pending: boolean;
  loading: boolean;
  error?: string;
  onCombine?: (ids: string[]) => void;
  combineDisabledReason?: string;
  composition?: ReactNode;
  onImport: (source: AddStudioCandidate) => Promise<StudioCandidate | undefined>;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [importPending, setImportPending] = useState(false);
  const [detailsId, setDetailsId] = useState<string>();
  const wasOpen = useRef(false);
  const touched = useRef(false);
  useEffect(() => {
    if (open && !loading && !wasOpen.current) {
      touched.current = false;
      setIds(selection);
      setQuery('');
      setImporting(false);
      setDetailsId(undefined);
    }
    // The active binding may resolve after the catalog. Never undo a manual deselection.
    if (open && !loading && !touched.current && !ids.length && selection.length) setIds(selection);
    if (!open || !loading) wasOpen.current = open;
  }, [open, loading, selection, ids.length]);
  const selected = ids.filter((sourceId) =>
    modules.some((item) => item.id === sourceId && item.candidate?.available)
  );
  const selectionChanged =
    selected.length !== selection.length ||
    selected.some((sourceId) => !selection.includes(sourceId));
  const busy = pending || importPending;
  const combineReason =
    combineDisabledReason ||
    (!onCombine
      ? 'Select a saved Workspace before combining sources.'
      : busy
        ? 'Wait for the current operation to finish.'
        : loading
          ? 'Loading sources…'
          : !selected.length
            ? 'Select at least one source to combine.'
            : undefined);
  const visible = modules.filter((item) =>
    [
      item.title,
      item.source,
      item.candidate?.source?.canonicalName,
      item.candidate?.source?.version,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent
        className="flex max-h-[90dvh] flex-col gap-0 overflow-clip rounded-[var(--radius-md)] bg-[var(--surface-card)] p-0 sm:max-w-[min(680px,96vw)]"
        showCloseButton={!busy}
        onCloseAutoFocus={(event) => {
          if (returnFocusRef?.current) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
      >
        <DialogHeader className="shrink-0 gap-1 border-b border-[var(--stroke-divider)] px-4 py-4 pr-12 text-left">
          <DialogTitle className="text-base font-semibold">Schema sources</DialogTitle>
          <DialogDescription className="text-sm">
            {workspaceLabel && <span className={s.destination}>{workspaceLabel}</span>}
            {composition
              ? 'Save as a candidate for review. The Workspace keeps its current definition.'
              : importing
                ? 'Add a published version to the repository. You can combine it after saving the source.'
                : 'Select the versions to combine. You can review the result before saving.'}
          </DialogDescription>
        </DialogHeader>
        {composition ??
          (importing ? (
            <SchemaSourceImport
              projectId={projectId}
              candidates={modules.flatMap((item) => (item.candidate ? [item.candidate] : []))}
              onImport={onImport}
              onBack={() => setImporting(false)}
              onBusyChange={setImportPending}
            />
          ) : (
            <>
              {modules.length > 0 || !loading ? (
                <div className={s.toolbar}>
                  {modules.length ? (
                    <Input
                      aria-label="Filter sources"
                      placeholder="Search sources…"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  ) : !error ? (
                    <span className={s.meta}>No sources in this project yet.</span>
                  ) : null}
                  <Button
                    variant="canvas-outline"
                    size="sm"
                    disabled={busy || loading}
                    onClick={() => setImporting(true)}
                  >
                    <Plus size={14} aria-hidden="true" /> Add source…
                  </Button>
                </div>
              ) : null}
              <div className={s.scroll}>
                {loading ? <output className={s.feedback}>Loading sources…</output> : null}
                {error ? (
                  <Alert title="Could not update sources" tone="error">
                    <p>{error}</p>
                  </Alert>
                ) : null}
                {visible.map((module, index) => {
                  const reason = removalBlockers[module.id];
                  const candidate = module.candidate;
                  const inputId = `${id}-source-${index}`;
                  return (
                    <div key={module.id}>
                      <div className={s.row} data-checked={selected.includes(module.id)}>
                        <input
                          id={inputId}
                          type="checkbox"
                          aria-label={`Select ${module.title} for combination`}
                          aria-describedby={`${inputId}-version`}
                          checked={selected.includes(module.id)}
                          disabled={busy || !candidate?.available}
                          onChange={() => {
                            touched.current = true;
                            setIds((current) =>
                              current.includes(module.id)
                                ? current.filter((value) => value !== module.id)
                                : [...current, module.id]
                            );
                          }}
                        />
                        <div className={s.identity}>
                          <label htmlFor={inputId}>{module.title}</label>
                          <p className={s.meta} id={`${inputId}-version`}>
                            <span>
                              {candidate?.source?.canonicalName ?? module.source} ·{' '}
                              {candidate?.source?.version ?? 'Unavailable'}
                            </span>
                            {candidate?.kind && ' · ' + candidate.kind}
                          </p>
                          {candidate && !candidate.available ? (
                            <p className={s.meta}>{candidate.reason ?? 'Source unavailable'}</p>
                          ) : null}
                          {reason ? (
                            <p id={`${inputId}-reason`} className={s.meta}>
                              {reason}
                            </p>
                          ) : null}
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Actions for ${module.title}`}
                              disabled={busy}
                            >
                              <MoreHorizontal size={16} aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onSelect={() =>
                                setDetailsId(detailsId === module.id ? undefined : module.id)
                              }
                            >
                              View source details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              aria-label={`Remove ${module.title}`}
                              disabled={busy || !!reason || !candidate}
                              aria-describedby={reason ? `${inputId}-reason` : undefined}
                              onSelect={() => onRemove(module.id)}
                            >
                              Remove from sources
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      {detailsId === module.id ? (
                        <dl className={s.details} aria-label={`Details for ${module.title}`}>
                          <dt>Source hash</dt>
                          <dd>
                            <code>{candidate?.source?.hash ?? 'Hash unavailable'}</code>
                          </dd>
                          <dt>Kind</dt>
                          <dd>{candidate?.kind ?? 'Unknown'}</dd>
                          {candidate?.description ? (
                            <>
                              <dt>Description</dt>
                              <dd>{candidate.description}</dd>
                            </>
                          ) : null}
                          {candidate?.license ? (
                            <>
                              <dt>License</dt>
                              <dd>{candidate.license}</dd>
                            </>
                          ) : null}
                        </dl>
                      ) : null}
                    </div>
                  );
                })}
                {!loading && !error && modules.length > 0 && !visible.length ? (
                  <p className={s.feedback}>No sources match this search.</p>
                ) : null}
              </div>
              {modules.length > 0 ? (
                <footer className={s.footer}>
                  {selected.length > 0 ? (
                    <span>
                      {selected.length} {selected.length === 1 ? 'source' : 'sources'} selected
                    </span>
                  ) : null}
                  {combineReason ? <span id={`${id}-combine-reason`}>{combineReason}</span> : null}
                  <Button
                    variant={selectionChanged && !combineReason ? 'default' : 'canvas-outline'}
                    size="sm"
                    disabled={!!combineReason}
                    aria-describedby={combineReason ? `${id}-combine-reason` : undefined}
                    onClick={() => onCombine?.(selected)}
                  >
                    Combine selected…
                  </Button>
                </footer>
              ) : null}
            </>
          ))}
      </DialogContent>
    </Dialog>
  );
}
