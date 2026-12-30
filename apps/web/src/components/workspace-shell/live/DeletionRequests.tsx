import { useState } from 'react';
import { ChangeBox, Counts } from '@/components/changes/ChangeBox';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { Button } from '@/components/ui/button';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import s from './DeletionRequests.module.css';

type Activity = LiveContext['activity'];
type Action = Activity['actions'][number];

/** Saved changes that only delete. Each one needs a person before the draft can be committed. */
export function deletionRequests(activity: Activity) {
  return activity.actions.filter(
    ({ deletionConfirmation }) => deletionConfirmation?.status === 'required'
  );
}

function DeletionRequest({
  action,
  activity,
  blocked,
}: {
  action: Action;
  activity: Activity;
  blocked?: string;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const paths = action.deletionConfirmation?.paths ?? [];
  const removed = proposalChanges(activity.cards[action.actionId] ?? []).rows.filter(
    ({ kind }) => kind === 'removed'
  );
  async function confirm() {
    setWorking(true);
    setError(undefined);
    try {
      await activity.confirmDeletion(action.actionId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not confirm the deletion.');
    } finally {
      setWorking(false);
    }
  }
  return (
    <ChangeBox
      label="Deletion to confirm"
      counts={<Counts total={paths.length} noun="deletion" parts={['Needs your confirmation']} />}
      action={
        <Button size="sm" disabled={!!blocked || working} onClick={() => void confirm()}>
          {working ? 'Confirming…' : 'Confirm deletion'}
        </Button>
      }
    >
      <p className={s.note}>
        {blocked ??
          'AI or a connected app removed this content. Without your yes it can’t be committed.'}
      </p>
      {error && (
        <p role="alert" className={s.note}>
          {error}
        </p>
      )}
      <ChangeRows label="Deleted content" columns={false}>
        {removed.length
          ? removed.map((row) => (
              <ChangeRow
                key={row.key + row.path}
                crumbs={row.crumbs}
                kind="removed"
                before={row.before}
              />
            ))
          : paths.map((path) => (
              <ChangeRow
                key={path}
                crumbs={changeCrumbs(authoringSemanticPath(path) ?? path)}
                kind="removed"
              />
            ))}
      </ChangeRows>
    </ChangeBox>
  );
}

export function DeletionRequests({ activity, blocked }: { activity: Activity; blocked?: string }) {
  return deletionRequests(activity).map((action) => (
    <DeletionRequest key={action.actionId} action={action} activity={activity} blocked={blocked} />
  ));
}
