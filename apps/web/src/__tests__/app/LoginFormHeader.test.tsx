// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LoginForm } from '@/app/login/LoginForm';

vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));

it.each([
  ['login', 'Sign in'],
  ['register', 'Create account'],
] as const)('keeps public navigation and the exact return target in %s mode', (mode, activeLabel) => {
  const callbackUrl = '/explore/schemas/t3x/backup-plan/1.0.0?view=browse&q=a%2Bb';
  render(<LoginForm mode={mode} callbackUrl={callbackUrl} agentEntry={false} />);

  const header = within(screen.getByRole('banner'));
  const navigation = header.getByRole('navigation', { name: 'Account access' });
  expect(header.getAllByRole('link')).toHaveLength(5);
  expect(header.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/explore');
  const global = within(header.getByRole('navigation', { name: 'Global' }));
  expect(global.getByRole('link', { name: 'Discover' })).toHaveAttribute('href', '/explore');
  expect(global.getByRole('link', { name: 'Browse' })).toHaveAttribute('href', '/explore/browse');
  expect(header.queryByText('/')).not.toBeInTheDocument();
  expect(within(navigation).getByRole('link', { current: 'page' })).toHaveAccessibleName(
    activeLabel
  );

  for (const [label, targetMode] of [
    ['Sign in', null],
    ['Create account', 'register'],
  ] as const) {
    const link = within(navigation).getByRole('link', { name: label });
    const url = new URL(link.getAttribute('href')!, window.location.origin);
    expect(url.pathname).toBe('/login');
    expect(url.searchParams.get('mode')).toBe(targetMode);
    expect(url.searchParams.get('callbackUrl')).toBe(callbackUrl);
  }
});

it.each([
  'login',
  'register',
] as const)('keeps Agent authorization focused when switching to %s', (mode) => {
  const callback = '/settings/agent-access/authorize?state=chat%2Btask&branch=release%2Fv2';
  render(<LoginForm mode={mode} callbackUrl={callback} agentEntry={mode === 'login'} />);
  const header = within(screen.getByRole('banner'));
  expect(header.getAllByRole('navigation')).toEqual([
    header.getByRole('navigation', { name: 'Account access' }),
  ]);
  expect(header.getAllByRole('link')).toHaveLength(2);
  expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login?' + new URLSearchParams({ callbackUrl: callback })
  );
});
