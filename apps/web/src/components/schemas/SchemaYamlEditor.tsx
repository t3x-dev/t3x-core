'use client';

import { StudioSchemaEditLocalContributionSchema } from '@t3x-dev/api-client';
import { dump, JSON_SCHEMA, load } from 'js-yaml';
import { Download } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { WorkspaceYOpsEditor } from '@/components/workspaces/WorkspaceYOpsEditor';
import { schemaDefinitionError } from '@/domain/schemas/fieldValidation';
import type { SchemaSaveState } from '@/types/schemas';

export function SchemaYamlEditor({
  open,
  onOpenChange,
  initialDefinition,
  initiallyDirty = false,
  autoSave = false,
  autoSavePaused = false,
  workspaceTitle,
  onSave,
  onReview,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDefinition?: Record<string, unknown>;
  initiallyDirty?: boolean;
  autoSave?: boolean;
  autoSavePaused?: boolean;
  workspaceTitle: string;
  onSave: (definition: Record<string, unknown>, intent: string) => Promise<void>;
  onReview: () => Promise<void>;
}) {
  const reviewHint = useId();
  const [yaml, setYaml] = useState('');
  const [baseline, setBaseline] = useState('');
  const [needsSave, setNeedsSave] = useState(false);
  const [intent, setIntent] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<'save' | 'review'>();
  const [confirmClose, setConfirmClose] = useState(false);
  const initialized = useRef(false);
  const saving = useRef(false);
  const hasSaved = useRef(false);
  const latestYaml = useRef(yaml);
  latestYaml.current = yaml;
  const editorEpoch = useRef(0);
  const [saveFailure, setSaveFailure] = useState<SchemaSaveState>();

  useEffect(() => {
    if (!open) {
      initialized.current = false;
      ++editorEpoch.current;
      return;
    }
    if (initialized.current) return;
    initialized.current = true;
    ++editorEpoch.current;
    saving.current = false;
    setBusy(undefined);
    setSaveFailure(undefined);
    const source = dump(initialDefinition ?? { nodes: {} }, { noRefs: true, lineWidth: 100 });
    setYaml(source);
    setBaseline(source);
    setNeedsSave(initiallyDirty);
    setIntent('');
    setError(undefined);
    setConfirmClose(false);
    hasSaved.current = false;
  }, [open, initialDefinition, initiallyDirty]);
  useEffect(
    () => () => {
      ++editorEpoch.current;
    },
    []
  );

  const parsed = useMemo(() => {
    try {
      const definition = StudioSchemaEditLocalContributionSchema.parse(
        load(yaml, { schema: JSON_SCHEMA }) ?? {}
      );
      // The shared transport also accepts partial contributions. This editor
      // always saves a complete definition; never silently switch write modes.
      if (definition.yschema !== '0.1')
        throw new Error("Keep yschema: '0.1' in the complete Schema definition.");
      if (autoSave) {
        const invalid = schemaDefinitionError(definition);
        if (invalid) throw new Error(invalid);
      }
      return { definition, error: undefined };
    } catch (cause) {
      return {
        definition: undefined,
        error: cause instanceof Error ? cause.message : 'Invalid Schema YAML.',
      };
    }
  }, [yaml, autoSave]);
  const dirty = needsSave || yaml !== baseline;
  useEffect(() => {
    if (!open || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [open, dirty]);

  function close() {
    if (saving.current) return;
    // The field draft stays mounted behind this editor; only new YAML edits
    // need discarding when returning to it.
    if (yaml !== baseline) setConfirmClose(true);
    else onOpenChange(false);
  }
  async function save(review = false, closeAfter = false) {
    if (saving.current || !parsed.definition) return;
    saving.current = true;
    const epoch = editorEpoch.current;
    setBusy(review ? 'review' : 'save');
    setError(undefined);
    setSaveFailure(undefined);
    let saved = hasSaved.current && !dirty;
    try {
      if (!saved) {
        await onSave(parsed.definition, intent.trim() || 'Edit Schema YAML.');
        if (editorEpoch.current !== epoch) return;
        setBaseline(yaml);
        setNeedsSave(false);
        hasSaved.current = true;
        saved = true;
      }
      if (latestYaml.current !== yaml) return;
      if (review) await onReview();
      else if (closeAfter) onOpenChange(false);
      setConfirmClose(false);
    } catch (cause) {
      if (editorEpoch.current !== epoch) return;
      const message = cause instanceof Error ? cause.message : 'Please try again.';
      setError(saved && review ? `Saved. Could not open Review: ${message}` : message);
      if (!saved)
        setSaveFailure({
          status:
            cause && typeof cause === 'object' && 'code' in cause && cause.code === 'CONFLICT'
              ? 'conflict'
              : 'failed',
          message,
        });
    } finally {
      if (editorEpoch.current === epoch) {
        saving.current = false;
        setBusy(undefined);
      }
    }
  }
  const saveCurrent = useRef(save);
  saveCurrent.current = save;
  useEffect(() => {
    if (
      !autoSave ||
      autoSavePaused ||
      !open ||
      !dirty ||
      !parsed.definition ||
      busy ||
      saveFailure ||
      confirmClose
    )
      return;
    const timer = window.setTimeout(() => void saveCurrent.current(), 800);
    return () => window.clearTimeout(timer);
  }, [
    autoSave,
    autoSavePaused,
    open,
    dirty,
    parsed.definition,
    busy,
    saveFailure,
    confirmClose,
    intent,
  ]);
  function download() {
    const url = URL.createObjectURL(new Blob([yaml], { type: 'application/yaml' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'schema-studio-definition.yaml';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        className="flex h-[min(860px,92dvh)] flex-col gap-0 overflow-hidden rounded-[var(--radius-md)] border-[var(--stroke-default)] bg-[var(--surface-panel)] p-0 sm:max-w-[min(1120px,96vw)]"
        showCloseButton={!busy}
      >
        <DialogHeader className="shrink-0 gap-1 border-b border-[var(--stroke-divider)] bg-[var(--surface-card)] px-4 py-3 pr-12 text-left">
          <DialogTitle className="text-sm font-medium leading-5">Schema YAML editor</DialogTitle>
          <DialogDescription className="text-xs leading-4">
            {autoSave
              ? 'Valid edits are saved automatically as a schema candidate.'
              : 'Save your edits as a schema candidate.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-[200px_minmax(0,1fr)] sm:grid-rows-1">
          <aside
            aria-label="YAML editor information"
            className="flex min-h-0 flex-wrap content-start items-start gap-4 overflow-auto border-b border-[var(--stroke-divider)] bg-[var(--surface-app)] p-4 text-xs sm:flex-col sm:flex-nowrap sm:gap-6 sm:border-r sm:border-b-0"
          >
            <div className="min-w-0 space-y-2">
              <h3 className="font-medium">Workspace</h3>
              <p className="break-words text-[var(--text-secondary)]">{workspaceTitle}</p>
            </div>
            <div className="min-w-0 space-y-2">
              <h3 className="font-medium">Candidate status</h3>
              <output className="block text-[var(--text-secondary)]" aria-live="polite">
                {busy === 'review'
                  ? 'Opening review…'
                  : busy
                    ? 'Saving…'
                    : saveFailure
                      ? `${saveFailure.status === 'conflict' ? 'Conflict' : 'Save failed'} · edits kept`
                      : dirty
                        ? autoSavePaused
                          ? 'Unsaved · resolve Schema checks'
                          : 'Unsaved changes'
                        : hasSaved.current
                          ? 'Candidate saved'
                          : 'No unsaved changes'}
              </output>
            </div>
            <Button
              variant="canvas-outline"
              size="sm"
              className="text-xs shadow-none"
              onClick={download}
              disabled={!!busy}
            >
              <Download size={14} aria-hidden="true" /> Download YAML
            </Button>
          </aside>
          <div className="flex min-h-0 min-w-0 flex-col">
            <div className="min-h-0 flex-1 bg-[var(--editor-bg)]">
              <WorkspaceYOpsEditor
                ariaLabel="Schema definition YAML editor"
                value={yaml}
                readOnly={busy === 'review' || (!!busy && !autoSave)}
                onChange={(value) => {
                  setYaml(value);
                  if (!saveFailure) setError(undefined);
                }}
              />
            </div>
            {parsed.error || error ? (
              <p
                role="alert"
                className="max-h-28 shrink-0 overflow-auto whitespace-pre-wrap border-t border-[var(--stroke-divider)] px-4 py-2 text-xs text-[var(--status-error)]"
              >
                {parsed.error || error}
              </p>
            ) : null}
            {!confirmClose ? (
              <label
                className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--stroke-divider)] px-4 py-2 text-xs text-[var(--text-secondary)]"
                htmlFor="schema-yaml-intent"
              >
                <span>Change description (optional)</span>
                <Input
                  id="schema-yaml-intent"
                  className="h-8 min-w-48 flex-1 bg-[var(--surface-panel)] text-xs shadow-none"
                  value={intent}
                  disabled={!!busy}
                  onChange={(event) => setIntent(event.target.value)}
                  placeholder="Describe this change"
                />
              </label>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--stroke-divider)] bg-[var(--surface-app)] px-4 py-2">
          {confirmClose ? (
            <>
              <p className="w-full text-sm">
                Save your YAML changes before closing? Discard returns to the field draft.
              </p>
              <Button
                size="sm"
                variant="ghost"
                disabled={!!busy}
                onClick={() => setConfirmClose(false)}
              >
                Keep editing
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={() => onOpenChange(false)}
              >
                Discard YAML edits
              </Button>
              <Button
                size="sm"
                disabled={!!busy || !parsed.definition}
                onClick={() => void save(false, true)}
              >
                Save candidate and close
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy || !parsed.definition || !dirty}
                onClick={() => void save()}
              >
                {saveFailure ? 'Retry save' : autoSave ? 'Save now' : 'Save candidate'}
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <span id={reviewHint} className="text-xs text-[var(--text-secondary)]">
                  Updates the workspace draft.
                </span>
                <Button
                  size="sm"
                  variant="commit"
                  aria-describedby={reviewHint}
                  disabled={!!busy || !parsed.definition}
                  onClick={() => void save(true)}
                >
                  Apply schema and review
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
