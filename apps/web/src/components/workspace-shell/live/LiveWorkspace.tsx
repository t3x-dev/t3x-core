'use client';

import { ArrowLeft, ArrowRight, Box, GitBranch } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import { type LiveContext, useLiveWorkspaceChat } from '@/hooks/workspaces/useLiveWorkspaceChat';
import { useProjectWorkspaces } from '@/hooks/workspaces/useProjectWorkspaces';
import { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { useAppearance } from '../appearance';
import { useAppearanceTool } from '../cards/AppearanceSettings';
import type { Thread } from '../shell';
import { useShellNavigation } from '../useShellNavigation';
import { WorkspaceShell } from '../WorkspaceShell';
import { LiveConversation } from './LiveConversation';
import { liveTools, withSuggestion } from './liveTools';
import styles from './RichMessage.module.css';

interface LiveProps {
  projectId: string;
  canEdit: boolean;
  exit: () => void;
}

export default function LiveWorkspace(props: LiveProps) {
  const user = useSessionUserId();
  const epoch = useSessionReadEpoch();
  return <WorkspaceSelection key={JSON.stringify([user, epoch, props.projectId])} {...props} />;
}

function WorkspaceSelection({ projectId, canEdit, exit }: LiveProps) {
  const [candidate, select] = useState<WorkspaceCandidate>();
  const list = useProjectWorkspaces(projectId, !candidate);
  if (candidate)
    return (
      <Connected
        key={candidate.id}
        candidate={candidate}
        canEdit={canEdit}
        back={() => select(undefined)}
      />
    );
  const available = list.workspaces.filter(
    (item) => item.projectId === projectId && item.status !== 'committed'
  );
  return (
    <section className={styles.selection} aria-label="Connect workspace">
      <button type="button" className={styles.link} onClick={exit}>
        <ArrowLeft size={15} />
        Sample data
      </button>
      <h2>
        <Box size={19} data-tone="blue" />
        Choose a workspace
      </h2>
      <p>Live chat saves messages here. Content changes need your approval.</p>
      {list.loading ? (
        <output>Loading workspaces…</output>
      ) : list.error ? (
        <div role="alert">
          {list.error}{' '}
          <button type="button" className={styles.link} onClick={list.refresh}>
            Retry
          </button>
        </div>
      ) : !available.length ? (
        <p>No active workspaces. Create one in Workspace first.</p>
      ) : (
        <ul>
          {available.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => select(item)}>
                <Box size={18} data-tone="blue" />
                <span>
                  {item.title}
                  <small>
                    {item.targetBranch} · {item.id}
                  </small>
                </span>
                <ArrowRight size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Connected({
  candidate,
  canEdit,
  back,
}: {
  candidate: WorkspaceCandidate;
  canEdit: boolean;
  back: () => void;
}) {
  const draft = useWorkspaceAuthoringBootstrap(candidate);
  const activity = useComposeActivity(candidate, draft.active);
  if (activity.view)
    return (
      <LiveShell context={{ candidate, canEdit, activity, view: activity.view }} back={back} />
    );
  return (
    <section className={styles.selection} aria-label="Draft connection">
      <button type="button" className={styles.link} onClick={back}>
        <ArrowLeft size={16} />
        Workspaces
      </button>
      <h2>
        {candidate.title} · {candidate.targetBranch}
      </h2>
      {(activity.loading || draft.busy) && <output>Loading draft…</output>}
      {(activity.error || draft.error) && <p role="alert">{activity.error ?? draft.error}</p>}
      {!draft.active ? (
        canEdit ? (
          <>
            <p>
              {draft.importSnapshot !== undefined
                ? 'Import this workspace’s existing edits into the draft?'
                : 'Initialize the private draft to start a live conversation.'}
            </p>
            <button
              className={styles.primary}
              type="button"
              disabled={draft.busy}
              onClick={() => void draft.start()}
            >
              {draft.importSnapshot !== undefined ? 'Confirm import' : 'Prepare draft'}
            </button>
          </>
        ) : (
          <p>Draft preparation requires edit access.</p>
        )
      ) : (
        !activity.loading && (
          <button type="button" className={styles.link} onClick={() => activity.refresh()}>
            Retry
          </button>
        )
      )}
    </section>
  );
}

function LiveShell({ context, back }: { context: LiveContext; back: () => void }) {
  const { candidate, activity, view } = context;
  const session = useLiveWorkspaceChat(context);
  const { current, conversations, scope, revision, proposal, latest } = session;
  const appearance = useAppearance('inset');
  const settings = useAppearanceTool(appearance);
  const threads: Thread[] = conversations.map((thread) => ({ ...thread, messages: [] }));
  const active = useMemo(() => ({ project: scope.projectId, thread: current }), [scope, current]);
  const { workspace, forProject } = useShellNavigation({
    active,
    projects: [{ id: scope.projectId, name: candidate.title, threads }],
    select: session.select,
  });
  const catalog = useMemo(
    () =>
      liveTools({
        scope,
        view,
        rows: session.fields,
        actions: activity.actions,
        cards: activity.cards,
        revision,
      }),
    [scope, view, session.fields, activity.actions, activity.cards, revision]
  );
  const suggestion =
    session.active && latest?.block?.kind === 'display'
      ? catalog.display(latest.block.target, latest)
      : session.active &&
          latest?.block?.kind === 'proposal' &&
          proposal.preview &&
          proposal.canApply
        ? catalog.proposal(latest.block, proposal.preview)
        : undefined;
  const name = threads.find((thread) => thread.id === current)?.name ?? 'Workspace chat';
  return (
    <WorkspaceShell
      {...forProject(scope.projectId)}
      title={candidate.title}
      status={
        <>
          <button
            type="button"
            className={styles.connected}
            onClick={back}
            disabled={proposal.busy || session.chat.isStreaming}
          >
            <GitBranch size={14} />
            {candidate.targetBranch} · Live chat
          </button>
          <button
            type="button"
            className={styles.appearance}
            onClick={() => workspace.current?.openTool(settings.id)}
          >
            <settings.icon size={15} />
            {settings.label}
          </button>
        </>
      }
      appearance={appearance.shown}
      threads={threads}
      tools={[...withSuggestion(catalog.tools, suggestion), settings]}
      renderConversation={(surface) => (
        <LiveConversation
          key={current}
          session={session}
          context={context}
          name={name}
          catalog={catalog}
          {...surface}
        />
      )}
    />
  );
}
