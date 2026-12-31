'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { ArrowUpRight, Moon, Sun, SunMoon } from 'lucide-react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { AccountAvatar } from '@/components/settings/AccountAvatar';
import { useAccountPlan } from '@/components/settings/accountPlan';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAccountIdentity } from '@/hooks/accounts/useAccountIdentity';
import { useSession } from '@/hooks/shared/useSession';
import styles from './AccountMenu.module.css';

const THEMES = [
  { value: 'system', label: 'Same as device', Icon: SunMoon },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
] as const;
const HELP = 'https://github.com/t3x-dev/t3x-core#readme';

/** The photo at the end of every header: who this is, Settings, the theme, and the way out. */
export function AccountMenu({
  discoverHref = '/explore',
  newProjectOwner,
  pendingInvitations = false,
}: {
  discoverHref?: string;
  newProjectOwner?: string | null;
  pendingInvitations?: boolean;
}) {
  const { name, photo, local } = useAccountIdentity();
  const plan = useAccountPlan();
  const { theme, setTheme } = useTheme();
  const { clear } = useSession();
  const paid = plan?.paid ?? false;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={styles.trigger} aria-label="Account menu">
        <AccountAvatar name={name} photo={photo} paid={paid} size={32} />
        {pendingInvitations && <span className={styles.dot} aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className={styles.menu}>
        <div className={styles.person}>
          <AccountAvatar name={name} photo={photo} paid={paid} size={40} />
          <div>
            <strong>{name}</strong>
            {(plan || local) && <span>{plan?.name ?? 'Local'}</span>}
          </div>
        </div>
        {/* On a phone the header keeps one row, so its links are here. */}
        <div className={styles.phone}>
          {newProjectOwner && (
            <DropdownMenuItem asChild className={styles.item}>
              <Link href={`/${encodeURIComponent(newProjectOwner)}/new`}>New project</Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild className={styles.item}>
            <Link href="/repositories">Your repositories</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={styles.item}>
            <Link href={discoverHref}>Discover</Link>
          </DropdownMenuItem>
          {!local && (
            <DropdownMenuItem asChild className={styles.item}>
              <Link href="/invitations">
                {pendingInvitations ? 'Invitations, pending' : 'Invitations'}
              </Link>
            </DropdownMenuItem>
          )}
        </div>
        <DropdownMenuItem asChild className={styles.item}>
          <Link href="/settings/profile">Account</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={styles.item}>
          <Link href="/settings">Settings</Link>
        </DropdownMenuItem>
        <div className={styles.theme}>
          <span id="account-theme">Theme</span>
          <Menu.RadioGroup
            className={styles.choices}
            aria-labelledby="account-theme"
            value={theme}
            onValueChange={setTheme}
          >
            {THEMES.map(({ value, label, Icon }) => (
              <Menu.RadioItem
                key={value}
                value={value}
                className={styles.choice}
                aria-label={label}
                title={label}
                onSelect={(event) => event.preventDefault()}
              >
                <Icon aria-hidden="true" />
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </div>
        <DropdownMenuItem asChild className={styles.item}>
          <a href={HELP} target="_blank" rel="noopener noreferrer">
            Help
            <ArrowUpRight aria-hidden="true" className="ml-1 size-3.5" />
          </a>
        </DropdownMenuItem>
        {!local && (
          <DropdownMenuItem className={styles.item} onSelect={() => void clear()}>
            Sign out
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
