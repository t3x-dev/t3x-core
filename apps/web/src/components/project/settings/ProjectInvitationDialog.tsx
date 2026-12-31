'use client';

import type { CollaborationUserSearchResult, ProjectGrantRole } from '@t3x-dev/api-client';
import { Loader2, Search, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatUserFacingError } from '@/domain/format/errors';
import type { useProjectCollaboration } from '@/hooks/accounts/useProjectCollaboration';
import palette from '@/styles/management-palette.module.css';
import styles from '../ProjectCollaborationPanel.module.css';

const PROJECT_ROLES: readonly ProjectGrantRole[] = ['admin', 'editor', 'viewer'];

function inviteeName(user: CollaborationUserSearchResult): string {
  return user.display_name || user.username || user.user_id;
}

export function inviteeLabel(user: CollaborationUserSearchResult): string {
  return user.username ? `@${user.username}` : inviteeName(user);
}

export function ProjectGuestRoleSelect({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id?: string;
  label: string;
  value: ProjectGrantRole;
  disabled: boolean;
  onChange: (role: ProjectGrantRole) => void;
}) {
  return (
    <select
      id={id}
      className={styles.role}
      aria-label={label}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value as ProjectGrantRole)}
    >
      {PROJECT_ROLES.map((role) => (
        <option key={role} value={role}>
          {role}
        </option>
      ))}
    </select>
  );
}

function UserLabel({ user }: { user: CollaborationUserSearchResult }) {
  return (
    <span className={styles.user}>
      <strong>{inviteeName(user)}</strong>
      <span>{user.username ? `@${user.username}` : user.user_id}</span>
    </span>
  );
}

/** Find one person by name. The parent mounts it only while its dialog is open. */
export function PersonPicker({
  disabled,
  onChange,
  searchUsers,
  selected,
}: {
  disabled: boolean;
  onChange: (user: CollaborationUserSearchResult | null) => void;
  searchUsers: ReturnType<typeof useProjectCollaboration>['searchUsers'];
  selected: CollaborationUserSearchResult | null;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CollaborationUserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    setResults([]);
    setSearchError('');
    if (selected || query.trim().length < 2) {
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchUsers(query.trim())
        .then((users) => {
          if (active) setResults(users);
        })
        .catch((cause) => {
          if (active) setSearchError(formatUserFacingError(cause, 'Failed to search users.'));
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, selected, searchUsers]);

  return selected ? (
    <button
      type="button"
      className={styles.selected}
      disabled={disabled}
      onClick={() => onChange(null)}
    >
      <UserLabel user={selected} />
      <span>Change</span>
    </button>
  ) : (
    <div className="grid gap-2">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-secondary)]"
        />
        <Input
          autoFocus
          aria-label="Search users"
          className="pl-9"
          placeholder="Search by username or display name"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {searching ? (
        <output className={styles.hint}>Searching…</output>
      ) : searchError ? (
        <p role="alert" className={styles.error}>
          {searchError}
        </p>
      ) : query.trim().length < 2 ? (
        <p className={styles.hint}>Type at least two characters.</p>
      ) : !results.length ? (
        <p className={styles.hint}>No users found.</p>
      ) : (
        <div className={styles.results}>
          {results.map((user) => (
            <button key={user.user_id} type="button" onClick={() => onChange(user)}>
              <UserLabel user={user} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type InvitationProps = Pick<
  ReturnType<typeof useProjectCollaboration>,
  'createInvitation' | 'searchUsers'
> & {
  onInvited: (recipientId: string, name: string, role: ProjectGrantRole) => void;
  onStart: () => void;
};

export function ProjectInvitationDialog({
  createInvitation,
  searchUsers,
  onInvited,
  onStart,
}: InvitationProps) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<CollaborationUserSearchResult | null>(null);
  const [role, setRole] = useState<ProjectGrantRole>('editor');
  const [inviteError, setInviteError] = useState('');
  const [sending, setSending] = useState(false);

  async function invite() {
    if (!selected || sending) return;
    setSending(true);
    setInviteError('');
    try {
      await createInvitation(selected.user_id, role);
      onInvited(selected.user_id, inviteeLabel(selected), role);
      setOpen(false);
      setSelected(null);
      setRole('editor');
    } catch (cause) {
      setInviteError(formatUserFacingError(cause, 'Failed to create project invitation.'));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (sending) return;
        if (next) onStart();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm">
          <UserPlus aria-hidden="true" size={15} /> Add people
        </Button>
      </DialogTrigger>
      <DialogContent className={`${palette.scope} ${styles.dialog}`} showCloseButton={!sending}>
        <DialogHeader>
          <DialogTitle>Add people to this project</DialogTitle>
          <DialogDescription>
            {selected
              ? 'Confirm the project guest role. It takes effect when the recipient accepts the invitation.'
              : 'Search by username or display name to invite a project guest.'}
          </DialogDescription>
        </DialogHeader>
        <PersonPicker
          disabled={sending}
          onChange={(user) => {
            setSelected(user);
            setInviteError('');
          }}
          searchUsers={searchUsers}
          selected={selected}
        />
        {inviteError && (
          <p className={styles.error} role="alert">
            {inviteError}
          </p>
        )}
        <DialogFooter className={styles.inviteActions}>
          <label htmlFor="project-invitation-role">
            Project guest role{' '}
            <ProjectGuestRoleSelect
              disabled={sending}
              value={role}
              id="project-invitation-role"
              label="Project invitation role"
              onChange={(next) => {
                setRole(next);
                setInviteError('');
              }}
            />
          </label>
          <Button
            size="sm"
            type="button"
            disabled={!selected || sending}
            onClick={() => void invite()}
          >
            {sending && <Loader2 className="size-4 animate-spin" />}
            {selected ? `Invite ${inviteeLabel(selected)}` : 'Send invitation'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
