// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { AppearancePalette } from '@/app/dev/ui-components/AppearancePalette';
import { useSettingsStore } from '@/store/settingsStore';

it('previews all design, accent and light / dark combinations without changing preferences', () => {
  const settings = useSettingsStore.getState();
  render(<AppearancePalette />);
  for (const [id, name] of [
    ['design1', 'Card desk'],
    ['design2', 'Split browser'],
    ['design3', 'Workflow board'],
  ]) {
    const design = screen.getByRole('button', { name });
    fireEvent.click(design);
    expect(design).toHaveAttribute('aria-pressed', 'true');
    for (const mode of ['Light', 'Dark']) {
      for (const accent of ['Blue', 'Purple', 'Teal']) {
        const card = screen.getByRole('article', { name: `${accent} · ${mode}` });
        expect(card).toHaveAttribute('data-design', id);
        expect(card).toHaveAttribute('data-accent-color', accent.toLowerCase());
        expect(card).toHaveAttribute('data-theme-preview', mode.toLowerCase());
        expect(within(card).getByRole('button', { name: 'Save' })).toHaveClass(
          'bg-[var(--action)]'
        );
        expect(within(card).getByRole('button', { name: 'Commit' })).toHaveClass(
          'bg-[var(--commit)]'
        );
      }
    }
  }
  expect(useSettingsStore.getState()).toBe(settings);
});
