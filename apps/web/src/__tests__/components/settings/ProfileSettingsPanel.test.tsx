// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileSettingsPanel } from '@/components/settings/ProfileSettingsPanel';
import { useSettingsStore } from '@/store/settingsStore';

const save = vi.fn();
const revoke = vi.fn();
const unlink = vi.fn();
const retry = vi.fn();
const profileState = {
  data: {
    name: 'Jordan Diaz',
    email: 'jordan@orbit-labs.com',
    avatar_url: null,
    timezone: 'America/Los_Angeles',
    sessions: [
      {
        id: 'sess_current',
        auth_method: 'local_password',
        user_agent: 'Mozilla/5.0 (Macintosh) Chrome/140 Safari/537',
        current: true,
        created_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
      {
        id: 'sess_other',
        auth_method: 'local_password',
        user_agent: 'Edge on Windows',
        current: false,
        created_at: new Date(Date.now() - 7_200_000).toISOString(),
        last_seen_at: new Date(Date.now() - 3_600_000).toISOString(),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ],
    linked_accounts: [
      {
        id: 'acct_github',
        provider: 'github',
        provider_account_id: 'jordan',
        created_at: new Date().toISOString(),
      },
      {
        id: 'acct_google',
        provider: 'google',
        provider_account_id: 'jordan@orbit-labs.com',
        created_at: new Date().toISOString(),
      },
    ],
  },
  loading: false,
  saving: false,
  error: null,
  retry,
  save,
  revoke,
  unlink,
};

const drawnPicture = vi.hoisted(() => vi.fn());
vi.mock('@/domain/photo', () => ({ drawnPicture, squarePhoto: vi.fn() }));

vi.mock('@/hooks/settings/useProfileSettings', () => ({
  useProfileSettings: (enabled: boolean) =>
    enabled ? profileState : { ...profileState, data: null },
}));

vi.mock('@/hooks/settings/useSettingsNamespace', () => ({
  useSettingsNamespace: () => ({ account: { namespace: { slug: 'jordan' } } }),
}));

describe('ProfileSettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
    act(() => {
      useSettingsStore.setState({ localWorkspaceName: 'Local user' });
    });
  });

  it('renames the one person of a server without accounts', async () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
    render(<ProfileSettingsPanel />);
    expect(screen.queryByRole('heading', { name: 'Devices' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Studio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(useSettingsStore.getState().localWorkspaceName).toBe('Studio'));
    expect(screen.getByText('Studio')).toBeVisible();
  });

  it('shows the account, how to sign in, and the devices', () => {
    render(<ProfileSettingsPanel />);
    expect(screen.getByText('Jordan Diaz')).toBeVisible();
    expect(screen.getByText('jordan@orbit-labs.com')).toBeVisible();
    expect(screen.getByText('America/Los Angeles')).toBeVisible();

    const devices = within(screen.getByRole('list', { name: 'Devices' }));
    expect(devices.getAllByRole('listitem')[0]).toHaveTextContent('Chrome on MacThis one');
    fireEvent.click(devices.getByRole('button'));
    expect(revoke).toHaveBeenCalledWith('sess_other');

    fireEvent.click(screen.getByRole('button', { name: 'Unlink GitHub' }));
    expect(unlink).toHaveBeenCalledWith('acct_github');
  });

  it('keeps the new name open after a failure, and changes nothing else when it saves', async () => {
    profileState.data.avatar_url = 'data:image/gif;base64,OLD' as never;
    save.mockRejectedValueOnce(new Error('Profile service unavailable'));
    render(<ProfileSettingsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    const input = await screen.findByLabelText('Name');
    fireEvent.change(input, { target: { value: 'Updated name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Profile service unavailable');
    expect(input).toHaveValue('Updated name');

    save.mockResolvedValueOnce({ ...profileState.data, name: 'Updated name' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save).toHaveBeenLastCalledWith({
      name: 'Updated name',
      avatar_url: null,
      timezone: 'America/Los_Angeles',
    });
    profileState.data.avatar_url = null;
  });

  it('replaces the photo with a ready-made logo, or with initials', async () => {
    drawnPicture.mockResolvedValue('data:image/webp;base64,LOGO');
    profileState.data.avatar_url = 'https://lh3.googleusercontent.com/a/photo' as never;
    save.mockImplementation(async (input) => ({ ...profileState.data, ...input }));
    render(<ProfileSettingsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Change photo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Orbit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save.mock.lastCall?.[0].avatar_url).toBe('data:image/webp;base64,LOGO');

    fireEvent.click(screen.getByRole('button', { name: 'Change photo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use initials' }));
    expect(within(screen.getByRole('dialog')).getByText('JD')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save.mock.lastCall?.[0].avatar_url).toBe(''));
    profileState.data.avatar_url = null;
  });
});
