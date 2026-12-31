// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { actionSources } from '@/domain/workspaces/actionSources';
import { describeReportedSource, needsVerification } from '@/domain/workspaces/reportedSource';

afterEach(cleanup);

const url = 't3x://projects/p-1/pull-requests/3/comments/pract_1';
const quote = 'Please wait 45 seconds.';

it('opens the pull request of a comment, and asks nobody to verify it', () => {
  render(
    <ReportedSource panel action={{ channel: 'mcp' }} projectId="p-1" source={{ quote, url }}>
      <button type="button">Mark as verified</button>
    </ReportedSource>
  );
  expect(screen.getByRole('link', { name: 'Comment on pull request 3' })).toHaveAttribute(
    'href',
    expect.stringContaining('pr=3')
  );
  expect(screen.queryByText(/verified/i)).toBeNull();
  expect(needsVerification({ url })).toBe(false);
  expect(needsVerification({ url: 'https://claude.ai/chat/1' })).toBe(true);
  expect(needsVerification({})).toBe(true);
});

it('does not link a comment of another project', () => {
  expect(describeReportedSource('p-2', { quote, url })).not.toHaveProperty('open');
});

it('finds the comment among the sources of a chat proposal', () => {
  const resource = { uri: url };
  const action = {
    generation: {
      preparation: {
        context: { sources: [resource] },
        bindings: [
          {
            paths: ['a'],
            evidence: [{ resource, locator: { scheme: 't3x.text-quote/v1', value: { quote } } }],
          },
        ],
      },
    },
  } as unknown as Parameters<typeof actionSources>[1];
  const { bindings, related } = actionSources('p-1', action);
  expect(bindings[0]?.evidence).toEqual([
    { name: 'pract_1', pullRequest: 3, quote, occurrence: 0 },
  ]);
  expect(related).toEqual([]);
});
