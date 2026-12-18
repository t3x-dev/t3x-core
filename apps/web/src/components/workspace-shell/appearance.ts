import { useState } from 'react';
import { useShellCopy } from './copy';
import { usePaneSizing } from './paneSizing';
import type { Appearance } from './shell';

export const defaultAppearance: Appearance = 'cards';

// Keep the trial local even when the applied choice survives navigation.
export function useAppearance(
  initial: Appearance = defaultAppearance,
  remember?: (value: Appearance) => void
) {
  const copy = useShellCopy();
  const [local, setLocal] = useState(initial);
  const applied = remember ? initial : local;
  const [trial, show] = useState<Appearance | null>(null);
  const shown = trial ?? applied;
  const sizing = usePaneSizing(!!remember, shown !== applied);
  return {
    shown,
    sizing,
    persistent: !!remember,
    applied,
    previewing: shown !== applied || sizing.previewing,
    show,
    cancel: () => {
      sizing.cancel();
      show(null);
    },
    apply: () => {
      if (shown !== applied) (remember ?? setLocal)(shown);
      sizing.apply();
      show(null);
    },
    status: (option: Appearance) =>
      option === applied ? copy.applied : option === shown ? copy.previewing : '',
  };
}

export type AppearanceState = ReturnType<typeof useAppearance>;
