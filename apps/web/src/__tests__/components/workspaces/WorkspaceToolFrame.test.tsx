// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { WorkspaceToolFrame } from '@/components/workspaces/WorkspaceToolFrame';

it('preserves local tool content across tab switches and omits empty controls', () => {
  const frame = (hidden: boolean) => (
    <WorkspaceToolFrame title="Share card" identity="main · 1234567" hidden={hidden}>
      <input aria-label="Local input" defaultValue="Unsent" />
    </WorkspaceToolFrame>
  );
  const ui = render(frame(false));
  const input = screen.getByLabelText('Local input');
  expect(ui.container.querySelector('footer')).toBeNull();
  ui.rerender(frame(true));
  expect(input).not.toBeVisible();
  ui.rerender(frame(false));
  expect(screen.getByLabelText('Local input')).toBe(input);
  expect(input).toHaveValue('Unsent');
  ui.rerender(
    <WorkspaceToolFrame
      title="Share card"
      feedback={<p role="alert">Unavailable</p>}
      secondary={<button type="button">Export</button>}
      primary={<button type="button">Copy version link</button>}
    >
      Preview
    </WorkspaceToolFrame>
  );
  const footer = within(ui.container.querySelector('footer')!);
  expect(footer.getByRole('alert')).toHaveTextContent('Unavailable');
  expect(footer.getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Export',
    'Copy version link',
  ]);
});
