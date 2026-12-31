'use client';

import type { CollaborationUserSearchResult } from '@t3x-dev/api-client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatUserFacingError } from '@/domain/format/errors';
import { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
import palette from '@/styles/management-palette.module.css';
import styles from '../ProjectCollaborationPanel.module.css';
import { inviteeLabel, PersonPicker } from './ProjectInvitationDialog';

/** Offer the repository to somebody else. It moves only when they accept. */
export function ProjectHandOver({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const { guestsQuery, invitationsQuery, createInvitation, revokeInvitation, searchUsers } =
    useProjectCollaboration(projectId);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<CollaborationUserSearchResult | null>(null);
  const [offeredTo, setOfferedTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!guestsQuery.data?.authorized_actions.includes('project:transfer')) return null;
  const offer = invitationsQuery.data?.invitations.find(
    ({ role, status, expires_at }) =>
      role === 'owner' && status === 'pending' && Date.parse(expires_at) > Date.now()
  );

  async function run(action: () => Promise<unknown>, failed: string) {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (cause) {
      setError(formatUserFacingError(cause, failed));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!selected) return;
    const sent = await run(
      () => createInvitation(selected.user_id, 'owner'),
      'Could not send the offer. Try again.'
    );
    if (!sent) return;
    setOfferedTo(inviteeLabel(selected));
    setSelected(null);
    setOpen(false);
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--stroke-divider)] pb-4">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
          Give this repository to someone else
        </p>
        <p className="mt-0.5 max-w-[520px] text-xs leading-[17px] text-[var(--text-secondary)]">
          {offer
            ? `Offered${offeredTo ? ` to ${offeredTo}` : ''}. It moves when they accept, until ${new Date(offer.expires_at).toLocaleDateString()}. Until then it stays yours.`
            : 'It moves to their account once they accept, with its full history and the people in it.'}
        </p>
        {error && !open ? (
          <p className="mt-1 text-xs text-[var(--status-error)]" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {offer ? (
        <Button
          disabled={busy}
          onClick={() =>
            void run(
              () => revokeInvitation(offer.invitation_id),
              'Could not take the offer back. Reload the page and try again.'
            )
          }
          type="button"
          variant="outline"
        >
          Take back
        </Button>
      ) : (
        <Button
          disabled={!invitationsQuery.data}
          onClick={() => {
            setError('');
            setOpen(true);
          }}
          type="button"
          variant="outline"
        >
          Give away
        </Button>
      )}

      <Dialog
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (!next) setSelected(null);
        }}
        open={open}
      >
        <DialogContent className={`${palette.scope} ${styles.dialog}`} showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Give {projectName} to someone else</DialogTitle>
            <DialogDescription>
              They get an invitation and have 7 days to accept. After that it is theirs, and you can
              open it only if they invite you. API keys and webhooks made for this repository stop.
              Old links lead to its new address.
            </DialogDescription>
          </DialogHeader>
          <PersonPicker
            disabled={busy}
            onChange={(user) => {
              setSelected(user);
              setError('');
            }}
            searchUsers={searchUsers}
            selected={selected}
          />
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button disabled={busy} onClick={() => setOpen(false)} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={!selected || busy} onClick={() => void send()} type="button">
              {selected ? `Offer to ${inviteeLabel(selected)}` : 'Send offer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
