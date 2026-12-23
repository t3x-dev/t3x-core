'use client';

import { Camera, ChevronRight, Laptop, Loader2, Monitor, Smartphone } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatUserFacingError } from '@/domain/format/errors';
import {
  type ProfileSession,
  type ProfileSettings,
  useProfileSettings,
} from '@/hooks/settings/useProfileSettings';
import { resolveLocalWorkspaceName, useSettingsStore } from '@/store/settingsStore';
import styles from './ProfileSettingsPanel.module.css';

const TIMEZONES = [
  ['America/Los_Angeles', '(GMT-08:00) Pacific Time (US & Canada)'],
  ['America/New_York', '(GMT-05:00) Eastern Time (US & Canada)'],
  ['Europe/London', '(GMT+00:00) London'],
  ['UTC', '(GMT+00:00) Coordinated Universal Time'],
  ['Asia/Shanghai', '(GMT+08:00) China Standard Time'],
  ['Asia/Tokyo', '(GMT+09:00) Japan Standard Time'],
] as const;

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'U'
  );
}

function relativeTime(value: string | null): string {
  if (!value) return 'Not recorded';
  const elapsed = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0) return 'Just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function sessionPresentation(session: ProfileSession, index: number) {
  if (session.current) {
    return {
      title: 'Current browser',
      detail: session.user_agent,
      Icon: Laptop,
    };
  }
  return {
    title: session.user_agent ?? 'Signed-in browser',
    detail: session.auth_method === 'local_password' ? 'Password sign-in' : session.auth_method,
    Icon: index % 2 === 0 ? Smartphone : Monitor,
  };
}

export function ProfileSettingsPanel() {
  const authDisabled = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const localWorkspaceName = useSettingsStore((state) => state.localWorkspaceName);
  const setLocalWorkspaceName = useSettingsStore((state) => state.setLocalWorkspaceName);
  const { data, loading, saving, error, retry, save, revoke, unlink } = useProfileSettings(
    !authDisabled
  );
  const [draft, setDraft] = useState<ProfileSettings | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (authDisabled) {
      setDraft({
        name: resolveLocalWorkspaceName(localWorkspaceName),
        email: null,
        avatar_url: null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        sessions: [
          {
            id: 'local-current-session',
            auth_method: 'local',
            user_agent: 'Local browser',
            current: true,
            created_at: new Date().toISOString(),
            last_seen_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          },
        ],
        linked_accounts: [],
      });
      return;
    }
    setDraft(data);
  }, [authDisabled, data, localWorkspaceName]);

  async function saveChanges() {
    if (!draft) return;
    if (authDisabled) {
      const name = resolveLocalWorkspaceName(draft.name);
      setLocalWorkspaceName(name);
      setDraft({ ...draft, name });
      toast.success('Local profile name saved in this browser');
      return;
    }
    setSaveError(null);
    try {
      await save({
        name: draft.name?.trim() || 'User',
        avatar_url: draft.avatar_url,
        timezone: draft.timezone,
      });
      toast.success('Profile saved');
    } catch (cause) {
      setSaveError(formatUserFacingError(cause, 'Failed to save profile.'));
    }
  }

  function chooseAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !draft) return;
    const reader = new FileReader();
    reader.onload = () =>
      setDraft((current) =>
        current ? { ...current, avatar_url: String(reader.result) } : current
      );
    reader.readAsDataURL(file);
    event.target.value = '';
  }

  async function signOutSession(id: string) {
    try {
      await revoke(id);
      toast.success('Session signed out');
    } catch (cause) {
      toast.error(formatUserFacingError(cause, 'Failed to sign out session.'));
    }
  }

  async function unlinkAccount(id: string, provider: string) {
    try {
      await unlink(id);
      toast.success(`${provider} account unlinked`);
    } catch (cause) {
      toast.error(formatUserFacingError(cause, 'Failed to unlink account.'));
    }
  }

  const displayName = draft?.name?.trim() || 'User';

  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          <Link href="/settings" draggable={false}>
            Settings
          </Link>
          <ChevronRight size={16} aria-hidden="true" />
          <h1 aria-current="page">Profile</h1>
        </nav>

        {loading ? (
          <div className={styles.loading}>
            <Loader2 size={22} className={styles.spin} />
            Loading profile
          </div>
        ) : null}
        {error && !draft ? (
          <div className={styles.error} role="alert">
            <span>{formatUserFacingError(error, 'Failed to load profile.')}</span>
            <button type="button" onClick={() => void retry()}>
              Retry
            </button>
          </div>
        ) : null}

        {draft ? (
          <>
            <section className={styles.card} aria-labelledby="profile-details">
              <div className={styles.identity}>
                <div className={styles.avatar}>
                  {draft.avatar_url ? (
                    <Image src={draft.avatar_url} alt="" width={70} height={70} unoptimized />
                  ) : (
                    initials(displayName)
                  )}
                </div>
                <div className={styles.identityText}>
                  <h2>{displayName}</h2>
                  {draft.email && <p>{draft.email}</p>}
                </div>
                <input
                  ref={fileInputRef}
                  className={styles.fileInput}
                  type="file"
                  accept="image/*"
                  onChange={chooseAvatar}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera aria-hidden="true" />
                  Edit avatar
                </Button>
              </div>
              <h2 id="profile-details">Personal details</h2>
              <div className={styles.formGrid}>
                <label htmlFor="profile-display-name">
                  <span>Display name</span>
                  <Input
                    id="profile-display-name"
                    value={draft.name ?? ''}
                    onChange={(event) => {
                      setDraft({ ...draft, name: event.target.value });
                      if (authDisabled) setLocalWorkspaceName(event.target.value);
                    }}
                    onBlur={(event) => {
                      if (!authDisabled) return;
                      const name = resolveLocalWorkspaceName(event.target.value);
                      setLocalWorkspaceName(name);
                      setDraft({ ...draft, name });
                    }}
                  />
                </label>
                <label htmlFor="profile-email">
                  <span>Email</span>
                  <Input
                    id="profile-email"
                    value={draft.email ?? ''}
                    placeholder="No email address"
                    disabled
                  />
                </label>
                <label className={styles.timezoneField}>
                  <span>Time zone</span>
                  <select
                    value={draft.timezone}
                    onChange={(event) => setDraft({ ...draft, timezone: event.target.value })}
                  >
                    {!TIMEZONES.some(([value]) => value === draft.timezone) ? (
                      <option value={draft.timezone}>{draft.timezone}</option>
                    ) : null}
                    {TIMEZONES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  size="sm"
                  className={styles.saveButton}
                  disabled={saving || !draft.name?.trim()}
                  onClick={() => void saveChanges()}
                >
                  {saving ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
              {saveError && (
                <p className="mt-2 break-words text-sm text-[var(--status-error)]" role="alert">
                  {saveError}
                </p>
              )}
            </section>

            {draft.linked_accounts.length ? (
              <section className={styles.card}>
                <h2>Connected accounts</h2>
                {draft.linked_accounts.map((account) => (
                  <div className={styles.accountRow} key={account.id}>
                    <div>
                      <strong>{account.provider}</strong>
                      <span>{account.provider_account_id}</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Unlink ${account.provider} account`}
                      onClick={() => void unlinkAccount(account.id, account.provider)}
                    >
                      Unlink
                    </Button>
                  </div>
                ))}
              </section>
            ) : null}

            <section className={styles.card} aria-labelledby="profile-sessions">
              <h2 id="profile-sessions">Sessions</h2>
              {draft.sessions.length ? (
                <>
                  <div className={styles.sessionHeader}>
                    <span>Device</span>
                    <span>Last active</span>
                  </div>
                  {draft.sessions.map((session, index) => {
                    const item = sessionPresentation(session, index);
                    return (
                      <div className={styles.sessionRow} key={session.id}>
                        <div className={styles.deviceCell}>
                          <item.Icon size={17} aria-hidden="true" />
                          <div>
                            <strong>{item.title}</strong>
                            {!authDisabled && item.detail && <span>{item.detail}</span>}
                          </div>
                        </div>
                        <span className={styles.activity}>
                          {relativeTime(session.last_seen_at)}
                        </span>
                        {!session.current && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void signOutSession(session.id)}
                          >
                            Sign out
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className={styles.emptySessions}>
                  {authDisabled
                    ? 'Local mode does not create account sessions.'
                    : 'No active sessions were found.'}
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
