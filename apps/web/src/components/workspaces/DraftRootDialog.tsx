'use client';

import type { PublishWorkspaceAuthoringInput } from '@t3x-dev/api-client';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { type DraftRootPlacement, previewDraftRoot } from '@/domain/workspaces/draftRoot';

export function DraftRootDialog({
  placement,
  stale,
  onSave,
  onClose,
}: {
  placement: DraftRootPlacement;
  stale: boolean;
  onSave: (input: PublishWorkspaceAuthoringInput) => Promise<unknown>;
  onClose: () => void;
}) {
  const { view, before, destinations, rootKey } = placement;
  const [destination, setDestination] = useState(
    destinations.length === 2 ? destinations[1]! : rootKey
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const saving = useRef(false);
  const preview = useMemo(() => {
    try {
      return previewDraftRoot(placement, destination);
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Cannot move these fields.' };
    }
  }, [placement, destination]);
  const request = useRef<{ destination: string; id: string } | undefined>(undefined);
  async function save() {
    if (saving.current || stale || !('operations' in preview)) return;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    if (request.current?.destination !== destination)
      request.current = { destination, id: crypto.randomUUID() };
    try {
      await onSave({
        request_id: request.current.id,
        expected_workspace_revision: view.workspaceRevision,
        expected_revision: view.compositionRevision,
        expected_ref_head: view.basis.refHead,
        operations: preview.operations,
        reason: 'Move existing fields under ' + destination + ' for Schema validation',
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this move.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving.current) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Move fields into the Schema structure</DialogTitle>
          <DialogDescription>
            The Schema expects fields under <code>{rootKey}</code>. This move only updates your
            draft. Preview the Schema or prepare review again after saving.
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-[var(--text-secondary)]">
          {view.basis.refName} · Workspace r{view.workspaceRevision} · Content r
          {view.compositionRevision}
        </p>
        {destinations.length > 1 && (
          <label className="flex items-center gap-3 text-sm">
            Move fields into
            <select
              className="rounded-md border bg-transparent px-2 py-1.5"
              disabled={busy || stale}
              value={destination}
              onChange={(event) => {
                setDestination(event.target.value);
                setError(undefined);
              }}
            >
              {destinations.map((path) => (
                <option key={path} value={path}>
                  {path}
                </option>
              ))}
            </select>
          </label>
        )}
        {'operations' in preview ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {Object.entries({ 'Saved draft': before, 'After move': preview.after }).map(
              ([label, value]) => (
                <section key={label} className="flex min-w-0 flex-col">
                  <h3 className="mb-2 text-sm font-medium">{label}</h3>
                  <pre className="max-h-64 flex-1 overflow-auto rounded-md border border-[var(--stroke-divider)] bg-[var(--surface-panel)] p-3 text-xs leading-5">
                    {JSON.stringify(value, null, 2)}
                  </pre>
                </section>
              )
            )}
          </div>
        ) : (
          <p role="alert">{preview.error}</p>
        )}
        {stale ? (
          <p role="alert">The draft changed. Close and preview the latest draft.</p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || stale || !('operations' in preview)}
            onClick={() => void save()}
          >
            {busy ? 'Saving…' : 'Save move to draft'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
