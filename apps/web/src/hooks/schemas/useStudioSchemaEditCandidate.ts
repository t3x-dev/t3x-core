'use client';

import type {
  SaveStudioSchemaEditCandidateInput,
  StudioSchemaEditCandidateRead,
} from '@t3x-dev/api-client';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSessionReadEpoch } from '@/hooks/shared/useSession';
import { ApiError } from '@/infrastructure/core';
import {
  readStudioSchemaEditCandidate,
  saveStudioSchemaEditCandidate,
} from '@/infrastructure/schemaStudio';
import { getSessionReadEpoch, getSessionUser } from '@/infrastructure/session';
import { notifySchemaCandidateUpdated } from '@/utils/schemaCandidateEvents';
import {
  cachedStudioDraft,
  readStudioDraft,
  StudioPreviewCacheContext,
  studioDraftKey,
} from './studioPreviewCache';

export function useStudioSchemaEditCandidate(
  projectId: string,
  workspaceId: string,
  workspaceRevision?: number,
  confirmedEmpty = false,
  previewBranch?: string,
  initial?: StudioSchemaEditCandidateRead,
  refreshWorkspace?: () => Promise<void>
) {
  const sessionId = useRef(getSessionUser()?.id ?? null);
  const sameSession = () => (getSessionUser()?.id ?? null) === sessionId.current;
  const readEpoch = useSessionReadEpoch();
  const key = JSON.stringify([
    sessionId.current,
    projectId,
    workspaceId,
    workspaceRevision,
    previewBranch,
  ]);
  const cache = useContext(StudioPreviewCacheContext);
  const previewRevision = previewBranch ? workspaceRevision : undefined;
  const reusable =
    !confirmedEmpty && workspaceRevision !== undefined && previewBranch
      ? cachedStudioDraft(
          cache,
          studioDraftKey(
            sessionId.current,
            projectId,
            workspaceId,
            workspaceRevision,
            previewBranch,
            readEpoch
          )
        )?.data
      : undefined;
  const epoch = useRef(0);
  const activeKey = useRef(key);
  activeKey.current = key;
  const mounted = useRef(false);
  // A Workspace can advance to a new read revision while its write reply is still in flight.
  const writeTarget = useMemo(
    () => ({ projectId, workspaceId, previewBranch }),
    [projectId, workspaceId, previewBranch]
  );
  const activeWriteTarget = useRef(writeTarget);
  activeWriteTarget.current = writeTarget;
  const readRequest = useRef(0);
  const running = useRef<{
    key: string;
    target: typeof writeTarget;
    facts: string;
    promise: Promise<Awaited<ReturnType<typeof saveStudioSchemaEditCandidate>>>;
  } | null>(null);
  const saveAttempt = useRef<
    | {
        target: typeof writeTarget;
        facts: string;
        input: SaveStudioSchemaEditCandidateInput;
      }
    | undefined
  >(undefined);
  const [result, setResult] = useState<{
    key: string;
    candidate: StudioSchemaEditCandidateRead | null;
    readEpoch?: number;
    error?: string;
  }>();
  const [pendingTarget, setPendingTarget] = useState<typeof writeTarget | null>(null);

  const refresh = useCallback(async () => {
    if (!sameSession()) {
      ++epoch.current;
      setPendingTarget(null);
      setResult({ key, candidate: null, error: 'Account changed. Reload Schema before editing.' });
      return;
    }
    if (
      !projectId ||
      !workspaceId ||
      !mounted.current ||
      activeKey.current !== key ||
      running.current?.key === key
    )
      return;
    const current = epoch.current;
    const token = ++readRequest.current;
    const startedReadEpoch = getSessionReadEpoch();
    const isCurrent = () =>
      mounted.current &&
      activeKey.current === key &&
      current === epoch.current &&
      sameSession() &&
      token === readRequest.current;
    try {
      const cacheKey =
        previewRevision !== undefined && previewBranch
          ? studioDraftKey(
              sessionId.current,
              projectId,
              workspaceId,
              previewRevision,
              previewBranch,
              startedReadEpoch
            )
          : undefined;
      const candidate = await (cacheKey
        ? readStudioDraft(cache, cacheKey).catch(async (error: unknown) => {
            if (!(error instanceof ApiError && error.code === 'CONFLICT') || !refreshWorkspace)
              throw error;
            if (!isCurrent()) return null;
            // A save can advance the Workspace between the inventory and candidate reads.
            await refreshWorkspace();
            return isCurrent() ? readStudioDraft(cache, cacheKey) : null;
          })
        : readStudioSchemaEditCandidate(projectId, workspaceId));
      if (!isCurrent()) return;
      const prefetched = cacheKey ? cachedStudioDraft(cache, cacheKey) : undefined;
      if (prefetched) prefetched.fromNavigation = false;
      setResult({
        key,
        candidate,
        readEpoch: previewRevision === undefined ? undefined : startedReadEpoch,
      });
    } catch (error) {
      if (isCurrent()) {
        setResult({
          key,
          candidate: null,
          error: error instanceof Error ? error.message : 'Schema edit candidate unavailable',
        });
      }
    }
  }, [cache, key, previewBranch, previewRevision, projectId, refreshWorkspace, workspaceId]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    ++epoch.current;
    setResult(undefined);
    if (initial) setResult({ key, candidate: initial, readEpoch: getSessionReadEpoch() });
    else if (!confirmedEmpty) void refresh();
    return () => {
      ++epoch.current;
      ++readRequest.current;
    };
  }, [refresh, confirmedEmpty, initial, key]);

  useEffect(() => {
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<{ projectId: string; workspaceId: string }>).detail;
      if (detail?.projectId === projectId && detail.workspaceId === workspaceId) void refresh();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === 't3x-user' || event.key === null) {
        void refresh();
        return;
      }
      if (event.key !== 't3x-schema-candidate-updated' || !event.newValue) return;
      try {
        updated(
          new CustomEvent('t3x-schema-candidate-updated', { detail: JSON.parse(event.newValue) })
        );
      } catch {
        /* Ignore unrelated malformed notifications. */
      }
    };
    const focus = () => {
      if (!confirmedEmpty) void refresh();
    };
    window.addEventListener('focus', focus);
    window.addEventListener('t3x-schema-candidate-updated', updated);
    window.addEventListener('storage', storage);
    window.addEventListener('t3x:session-changed', focus);
    return () => {
      window.removeEventListener('focus', focus);
      window.removeEventListener('t3x-schema-candidate-updated', updated);
      window.removeEventListener('storage', storage);
      window.removeEventListener('t3x:session-changed', focus);
    };
  }, [projectId, workspaceId, refresh, confirmedEmpty]);

  const current = result?.key === key ? result : undefined;
  const accessChanged = current?.readEpoch !== undefined && current.readEpoch !== readEpoch;
  return {
    candidate: accessChanged ? null : current ? current.candidate : (initial ?? reusable ?? null),
    error: accessChanged
      ? 'Session access changed. Reload the Schema before editing.'
      : current?.error,
    loading:
      Boolean(projectId && workspaceId) && !confirmedEmpty && !current && !initial && !reusable,
    pending: pendingTarget === writeTarget,
    refresh,
    save: (input: SaveStudioSchemaEditCandidateInput) => {
      if (
        !sameSession() ||
        !mounted.current ||
        activeKey.current !== key ||
        !projectId ||
        !workspaceId
      )
        return Promise.reject(new Error('The Schema editing context changed. Reopen the Draft.'));
      const startedReadEpoch = getSessionReadEpoch();
      const isCurrent = () =>
        mounted.current &&
        sameSession() &&
        activeWriteTarget.current === writeTarget &&
        getSessionReadEpoch() === startedReadEpoch;
      const { retryKey: _retryKey, ...facts } = input;
      const fingerprint = canonicalJson(JSON.parse(JSON.stringify(facts)));
      const pending = running.current;
      if (pending?.target === writeTarget) {
        return pending.facts === fingerprint
          ? pending.promise
          : Promise.reject(new Error('Schema is already saving. Wait before saving another edit.'));
      }
      if (
        saveAttempt.current?.target !== writeTarget ||
        saveAttempt.current.facts !== fingerprint
      ) {
        saveAttempt.current = {
          target: writeTarget,
          facts: fingerprint,
          input: structuredClone(input),
        };
      }
      const attempt = saveAttempt.current;
      // Reads started before this write cannot acknowledge or replace its result.
      ++readRequest.current;
      setPendingTarget(writeTarget);
      const run = async () => {
        let saved: Awaited<ReturnType<typeof saveStudioSchemaEditCandidate>>;
        try {
          saved = await saveStudioSchemaEditCandidate(projectId, workspaceId, attempt.input);
        } catch (error) {
          if (!isCurrent()) throw error;
          // A lost response does not prove that the write failed. Only retry the
          // exact request after the server identifies it as the saved attempt.
          const recovered = await readStudioSchemaEditCandidate(projectId, workspaceId).catch(
            () => null
          );
          if (!isCurrent() || recovered?.retryKey !== attempt.input.retryKey) throw error;
          saved = await saveStudioSchemaEditCandidate(projectId, workspaceId, attempt.input);
        }
        if (!isCurrent()) throw new Error('The Schema editing context changed. Reopen the Draft.');
        if (saveAttempt.current === attempt) saveAttempt.current = undefined;
        // Acknowledging the write must not replace a read for a newer Workspace revision.
        if (activeKey.current === key) {
          ++readRequest.current;
          setResult({ key, candidate: saved.candidate });
        }
        notifySchemaCandidateUpdated(projectId, workspaceId);
        return saved;
      };
      const promise = run().finally(() => {
        if (running.current?.promise !== promise) return;
        running.current = null;
        if (mounted.current)
          setPendingTarget((current) => (current === writeTarget ? null : current));
      });
      running.current = { key, target: writeTarget, facts: fingerprint, promise };
      return promise;
    },
  };
}
