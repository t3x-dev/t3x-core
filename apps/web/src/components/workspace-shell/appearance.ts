import { useState } from 'react';
import { useShellCopy } from './copy';
import type { Appearance } from './shell';

// The page owns both values, including while the tool is closed or hidden.
export function useAppearance(initial: Appearance) {
  const copy = useShellCopy();
  const [applied, setApplied] = useState(initial);
  const [shown, show] = useState(initial);
  return {
    shown,
    applied,
    previewing: shown !== applied,
    show,
    cancel: () => show(applied),
    apply: () => setApplied(shown),
    status: (option: Appearance) =>
      option === applied ? copy.applied : option === shown ? copy.previewing : '',
  };
}

export type AppearanceState = ReturnType<typeof useAppearance>;
