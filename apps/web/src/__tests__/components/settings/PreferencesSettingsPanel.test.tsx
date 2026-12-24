// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn();

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'light', setTheme }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn() },
}));

import { PreferencesSettingsPanel } from '@/components/settings/PreferencesSettingsPanel';
import { useSettingsStore } from '@/store/settingsStore';

describe('PreferencesSettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      useSettingsStore.setState({
        designVariant: 'design1',
        density: 'comfortable',
        accentColor: 'blue',
        reducedMotion: false,
      });
    });
  });

  it('renders the appearance setting groups and design choices', () => {
    render(<PreferencesSettingsPanel />);
    expect(screen.getByRole('heading', { name: 'Theme' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Design' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'design1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'design2' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('button', { name: 'design3' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('heading', { name: 'Density' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Accent color' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Reduced motion' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the saved accent while previewing another named swatch', () => {
    useSettingsStore.setState({ accentColor: 'teal' });
    render(<PreferencesSettingsPanel />);
    const blue = screen.getByRole('button', { name: 'Blue' });
    expect(screen.getByRole('button', { name: 'Teal' })).toHaveAttribute('aria-pressed', 'true');
    expect(blue.querySelector('[data-color]')).toHaveAttribute('data-color', 'blue');
    fireEvent.click(blue);
    expect(blue).toHaveAttribute('aria-pressed', 'true');
    expect(useSettingsStore.getState().accentColor).toBe('teal');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(useSettingsStore.getState().accentColor).toBe('blue');
  });

  it('saves the selected appearance preferences together', () => {
    render(<PreferencesSettingsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    const design3 = screen.getByRole('button', { name: 'design3' });
    fireEvent.click(design3);
    expect(design3).toHaveAttribute('aria-pressed', 'true');
    expect(useSettingsStore.getState().designVariant).toBe('design1');
    fireEvent.click(screen.getByRole('button', { name: 'Compact' }));
    fireEvent.click(screen.getByRole('button', { name: 'Purple' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Reduced motion' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(useSettingsStore.getState()).toMatchObject({
      designVariant: 'design3',
      density: 'compact',
      accentColor: 'purple',
      reducedMotion: true,
    });
  });
});
