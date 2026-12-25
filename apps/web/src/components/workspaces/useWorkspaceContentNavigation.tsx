import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** Local cards survive tool switches; leaving Compose requires an explicit disposition. */
export function useWorkspaceContentNavigation({
  dirty,
  unapplied,
  busy,
  canSave,
  retryOriginal,
  selection,
  dialogClassName,
  recoveryRequired,
  inspectRecoveredDraft,
  error,
  save,
  discard,
}: {
  dirty: boolean;
  unapplied: boolean;
  busy: boolean;
  canSave: boolean;
  retryOriginal: boolean;
  dialogClassName?: string;
  selection?: { branch: string; paths: string[]; total: number };
  recoveryRequired: boolean;
  inspectRecoveredDraft: () => void;
  error?: string | null;
  save: () => Promise<boolean>;
  discard: () => boolean;
}) {
  const partial =
    selection && selection.paths.length > 0 && selection.paths.length < selection.total;
  const pending = useRef<{ navigate: () => void; afterSave: () => void } | null>(null);
  const [open, setOpen] = useState(false);
  const [saveIncomplete, setSaveIncomplete] = useState(false);
  const current = useRef({ dirty, busy });
  current.current = { dirty, busy };
  const skip = useRef(false);
  const skipTraversal = useRef(false);
  const requestNavigation = useCallback((navigate: () => void, afterSave = navigate) => {
    if (!current.current.dirty && !current.current.busy) return navigate();
    pending.current = { navigate, afterSave };
    setSaveIncomplete(false);
    setOpen(true);
  }, []);
  const continueNavigation = (saved = false) => {
    const action = pending.current;
    pending.current = null;
    setOpen(false);
    if (saved) action?.afterSave();
    else action?.navigate();
  };
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const click = (event: MouseEvent) => {
      if (skip.current) {
        skip.current = false;
        return;
      }
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.download ||
        (link.target && link.target !== '_self') ||
        link.href === location.href
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      requestNavigation(() => {
        skip.current = true;
        link.click();
        skip.current = false;
      });
    };
    const navigation = (
      window as Window & { navigation?: EventTarget & { traverseTo: (key: string) => unknown } }
    ).navigation;
    const traverse = (raw: Event) => {
      const event = raw as Event & {
        navigationType: string;
        destination: { key: string; url: string };
      };
      if (event.navigationType !== 'traverse') return;
      if (skipTraversal.current) {
        skipTraversal.current = false;
        return;
      }
      if (event.defaultPrevented || !event.cancelable || event.destination.url === location.href)
        return;
      event.preventDefault();
      requestNavigation(() => {
        skipTraversal.current = true;
        navigation?.traverseTo(event.destination.key);
      });
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    navigation?.addEventListener('navigate', traverse);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
      navigation?.removeEventListener('navigate', traverse);
    };
  }, [dirty, requestNavigation]);
  return {
    requestNavigation,
    dialog: (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          if (!next) pending.current = null;
          setOpen(next);
        }}
      >
        <DialogContent className={dialogClassName}>
          <DialogHeader>
            <DialogTitle>{dirty || busy ? 'Unsaved Content changes' : 'Content saved'}</DialogTitle>
            <DialogDescription>
              {!dirty && !busy ? (
                'Your Draft has been saved.'
              ) : selection && recoveryRequired ? (
                'Check the original save before leaving. Your remaining edits stay local.'
              ) : recoveryRequired ? (
                retryOriginal ? (
                  'The original save may have completed. Check its receipt before continuing. If missing, the same save will be retried. Inspect the updated Draft before Review.'
                ) : (
                  (error ?? 'Checking the previous save…')
                )
              ) : unapplied ? (
                'Return to the editor to apply your input, or discard it with any other local changes.'
              ) : selection ? (
                <>
                  {selection.paths.length} of {selection.total} selected for your private draft on{' '}
                  <bdi className="wrap-anywhere">{selection.branch}</bdi>.
                  {selection.paths.length === 1 && (
                    <bdi className="block wrap-anywhere">{selection.paths[0]}</bdi>
                  )}
                  {partial && ' Unselected changes stay local. You’ll stay in Workspace.'}
                </>
              ) : (
                'Save all applied changes, discard local changes, or keep editing.'
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:flex-wrap">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                pending.current = null;
                setOpen(false);
              }}
            >
              {unapplied ? 'Return to editor to apply' : 'Keep editing'}
            </Button>
            {!dirty && !busy ? (
              <Button onClick={() => continueNavigation(true)}>Continue</Button>
            ) : selection && recoveryRequired ? (
              <Button
                disabled={busy}
                onClick={() => {
                  pending.current = null;
                  setOpen(false);
                  inspectRecoveredDraft();
                }}
              >
                Check save status
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  disabled={busy || recoveryRequired}
                  onClick={() => {
                    if (discard()) continueNavigation();
                  }}
                >
                  Discard local changes and continue
                </Button>
                {!unapplied ? (
                  <Button
                    disabled={busy || !canSave}
                    onClick={async () => {
                      if (!(await save())) {
                        setSaveIncomplete(true);
                      } else if (retryOriginal) {
                        // A recovered write can change the inspected revision. Never resume
                        // a Review action captured before its receipt was known.
                        pending.current = null;
                        setOpen(false);
                        inspectRecoveredDraft();
                      } else continueNavigation(true);
                    }}
                  >
                    {retryOriginal
                      ? 'Check and retry original save'
                      : selection
                        ? partial
                          ? 'Save selected changes'
                          : 'Save selected and continue'
                        : 'Save and continue'}
                  </Button>
                ) : null}
              </>
            )}
          </DialogFooter>
          {saveIncomplete && dirty ? (
            <output>{error ?? 'Local changes remain. Save them before continuing.'}</output>
          ) : null}
        </DialogContent>
      </Dialog>
    ),
  };
}
