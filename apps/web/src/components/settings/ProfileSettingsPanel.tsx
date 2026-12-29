'use client';

import { KeyRound, Laptop, Smartphone } from 'lucide-react';
import { type ChangeEvent, useRef, useState, useSyncExternalStore } from 'react';
import { Input } from '@/components/ui/input';
import { formatUserFacingError } from '@/domain/format/errors';
import { relativeTime } from '@/domain/format/formatters';
import { deviceName } from '@/domain/format/person';
import { squarePhoto } from '@/domain/photo';
import { useAccountIdentity } from '@/hooks/accounts/useAccountIdentity';
import {
  type ProfileSession,
  type ProfileSettings,
  useProfileSettings,
} from '@/hooks/settings/useProfileSettings';
import { copyText, useRowAction } from '@/hooks/settings/useRowAction';
import { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import { useSession, useSessionUser } from '@/hooks/shared/useSession';
import { resolveLocalWorkspaceName, useSettingsStore } from '@/store/settingsStore';
import { AccountAvatar } from './AccountAvatar';
import { useAccountPlan } from './accountPlan';
import { BrandMark } from './BrandMark';
import {
  IconTile,
  RowButton,
  SettingsDialog,
  SettingsField,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
  SettingsSelect,
} from './SettingsList';

type Change = Partial<Pick<ProfileSettings, 'name' | 'avatar_url' | 'timezone'>>;
type Field = 'name' | 'timezone';

const PROVIDERS: Record<string, string> = { github: 'GitHub', google: 'Google' };
const provider = (id: string) => PROVIDERS[id.toLowerCase()] ?? id;
const noSubscription = () => () => {};

export function ProfileSettingsPanel() {
  const { name, photo, local } = useAccountIdentity();
  const setLocalName = useSettingsStore((state) => state.setLocalWorkspaceName);
  const paid = useAccountPlan()?.paid;
  const { data, loading, error, retry, save, revoke, unlink } = useProfileSettings(!local);
  const slug = useSettingsNamespace().account?.namespace.slug;
  const origin = useSyncExternalStore(
    noSubscription,
    () => window.location.origin,
    () => ''
  );
  const user = useSessionUser();
  const { setUser } = useSession();
  const { busy, run } = useRowAction();
  const [editing, setEditing] = useState<Field | null>(null);
  const file = useRef<HTMLInputElement>(null);

  if (!local && !data)
    return (
      <SettingsGroup title="Profile" main>
        {loading ? (
          <SettingsNote>Loading</SettingsNote>
        ) : (
          <SettingsNote error retry={() => void retry()}>
            {formatUserFacingError(error, 'Could not load your profile.')}
          </SettingsNote>
        )}
      </SettingsGroup>
    );

  const shown = data?.name || name;

  async function change(input: Change) {
    if (!data) return;
    const next = await save({
      name: data.name || name,
      avatar_url: data.avatar_url,
      timezone: data.timezone,
      ...input,
    } as Parameters<typeof save>[0]);
    // The header shows the same name and photo.
    if (user) setUser({ ...user, name: next.name, avatar_url: next.avatar_url });
  }

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (chosen)
      void run(
        'photo',
        async () => change({ avatar_url: await squarePhoto(chosen) }),
        'Photo changed',
        'Could not use this picture. Try another one.'
      );
  }

  return (
    <>
      <SettingsGroup title="Profile" main>
        <SettingsList label="Profile" columns="facts">
          <SettingsRow
            name="Photo"
            detail={
              <AccountAvatar name={shown} photo={data?.avatar_url ?? photo} paid={paid} size={44} />
            }
            action={
              !local && (
                <>
                  <input
                    ref={file}
                    type="file"
                    accept="image/*"
                    hidden
                    aria-label="Choose a photo"
                    onChange={choosePhoto}
                  />
                  <RowButton
                    aria-label="Change photo"
                    disabled={busy === 'photo'}
                    onClick={() => file.current?.click()}
                  >
                    Change
                  </RowButton>
                </>
              )
            }
          />
          <SettingsRow
            name="Name"
            detail={shown}
            action={
              <RowButton aria-label="Edit name" onClick={() => setEditing('name')}>
                Edit
              </RowButton>
            }
          />
          {slug && (
            <SettingsRow
              name="Address"
              detail={`${origin.replace(/^https?:\/\//, '')}/${slug}`}
              action={
                <RowButton
                  aria-label="Copy address"
                  onClick={() => void copyText(`${origin}/${slug}`, 'Address copied')}
                >
                  Copy
                </RowButton>
              }
            />
          )}
          {data && (
            <>
              <SettingsRow name="Email" detail={data.email ?? 'Not set'} />
              <SettingsRow
                name="Time zone"
                detail={data.timezone.replaceAll('_', ' ')}
                action={
                  <RowButton aria-label="Edit time zone" onClick={() => setEditing('timezone')}>
                    Edit
                  </RowButton>
                }
              />
            </>
          )}
        </SettingsList>
      </SettingsGroup>

      {data && data.linked_accounts.length > 0 && (
        <SettingsGroup title="Sign in">
          <SettingsList label="Sign in">
            {data.linked_accounts.map((account) => {
              const label = provider(account.provider);
              return (
                <SettingsRow
                  key={account.id}
                  icon={
                    <IconTile>
                      {PROVIDERS[account.provider.toLowerCase()] ? (
                        <BrandMark name={label} />
                      ) : (
                        <KeyRound />
                      )}
                    </IconTile>
                  }
                  name={label}
                  status="On"
                  tone="good"
                  action={
                    <RowButton
                      aria-label={`Unlink ${label}`}
                      disabled={busy === account.id}
                      onClick={() =>
                        void run(
                          account.id,
                          () => unlink(account.id),
                          `${label} unlinked`,
                          `Could not unlink ${label}.`
                        )
                      }
                    >
                      Unlink
                    </RowButton>
                  }
                />
              );
            })}
          </SettingsList>
        </SettingsGroup>
      )}

      {data && data.sessions.length > 0 && (
        <SettingsGroup title="Devices">
          <SettingsList label="Devices">
            {[...data.sessions]
              .sort((a, b) => Number(b.current) - Number(a.current))
              .map((session) => (
                <DeviceRow
                  key={session.id}
                  session={session}
                  busy={busy === session.id}
                  onSignOut={(device) =>
                    void run(
                      session.id,
                      () => revoke(session.id),
                      `${device} signed out`,
                      `Could not sign out ${device}.`
                    )
                  }
                />
              ))}
          </SettingsList>
        </SettingsGroup>
      )}

      {editing && (
        <EditDialog
          field={editing}
          value={editing === 'name' ? shown : (data?.timezone ?? 'UTC')}
          onClose={() => setEditing(null)}
          onSave={async (value) => {
            if (local) setLocalName(resolveLocalWorkspaceName(value));
            else await change({ [editing]: value });
          }}
        />
      )}
    </>
  );
}

function DeviceRow({
  session,
  busy,
  onSignOut,
}: {
  session: ProfileSession;
  busy: boolean;
  onSignOut: (device: string) => void;
}) {
  const device = deviceName(session.user_agent);
  return (
    <SettingsRow
      icon={<IconTile>{device.phone ? <Smartphone /> : <Laptop />}</IconTile>}
      name={device.name}
      status={session.current ? 'This one' : relativeTime(session.last_seen_at)}
      tone={session.current ? 'good' : undefined}
      action={
        !session.current && (
          <RowButton
            aria-label={`Sign out ${device.name}`}
            disabled={busy}
            onClick={() => onSignOut(device.name)}
          >
            Sign out
          </RowButton>
        )
      }
    />
  );
}

function EditDialog({
  field,
  value,
  onClose,
  onSave,
}: {
  field: Field;
  value: string;
  onClose: () => void;
  onSave: (value: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = field === 'name' ? 'Name' : 'Time zone';

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await onSave(draft.trim());
      onClose();
    } catch (cause) {
      setError(formatUserFacingError(cause, 'Could not save. Try again.'));
      setBusy(false);
    }
  }

  return (
    <SettingsDialog
      title={`Edit ${label.toLowerCase()}`}
      submit="Save"
      busy={busy}
      disabled={!draft.trim()}
      error={error}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <SettingsField label={label}>
        {field === 'name' ? (
          <Input
            value={draft}
            maxLength={100}
            required
            onChange={(event) => setDraft(event.target.value)}
          />
        ) : (
          <SettingsSelect value={draft} onChange={(event) => setDraft(event.target.value)}>
            {[...new Set([value, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll('_', ' ')}
              </option>
            ))}
          </SettingsSelect>
        )}
      </SettingsField>
    </SettingsDialog>
  );
}
