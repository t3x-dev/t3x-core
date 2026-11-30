// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LoginForm } from '@/app/login/LoginForm';

vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));

it.each([
  ['login', 'Sign in'],
  ['register', 'Create account'],
] as const)('shows only account navigation in the %s header and retains the callback', (mode, activeLabel) => {
  const callbackUrl = '/settings/agent-access/authorize?state=chat%2Btask&branch=release%2Fv2';
  render(<LoginForm mode={mode} callbackUrl={callbackUrl} agentEntry={false} />);

  const header = within(screen.getByRole('banner'));
  const navigation = header.getByRole('navigation', { name: 'Account access' });
  expect(header.getAllByRole('navigation')).toEqual([navigation]);
  expect(header.getAllByRole('link')).toHaveLength(2);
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
