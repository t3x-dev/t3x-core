// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ProjectIntegritySettings } from '@/components/project/settings/ProjectIntegritySettings';
import type { VerifyResult } from '@/types/api';

const result: VerifyResult = {
  valid: true,
  total: 7,
  // The longest line of commits, which a merged branch makes shorter than the whole history.
  verified_depth: 5,
  entry_points: 1,
  errors: { hash_mismatch: [], parent_not_found: [], other: [] },
  verified_at: '2026-12-31T00:48:41.000Z',
};
const check = async (answer: VerifyResult) => {
  render(<ProjectIntegritySettings onVerify={async () => answer} />);
  fireEvent.click(screen.getByRole('button', { name: 'Run check' }));
  await screen.findByRole('button', { name: 'Run again' });
};

it('says how many commits were checked, not how long the longest line is', async () => {
  await check(result);
  expect(screen.getByText('History verified')).toBeInTheDocument();
  expect(screen.getByText(/^Checked all 7 commits at /)).toBeInTheDocument();
});

it('names a commit that could not be verified', async () => {
  await check({
    ...result,
    valid: false,
    errors: { ...result.errors, other: ['CommitV2 sha256:abc: graph verification failed'] },
  });
  expect(screen.getByText('1 integrity problem found')).toBeInTheDocument();
  expect(screen.getByText(/graph verification failed/)).toBeInTheDocument();
});
