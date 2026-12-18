import { useLayoutEffect, useState } from 'react';

interface PaneWidths {
  sidebar?: number; // pixels
  chat?: number; // fraction of the space shared by chat and tools
}

interface Sizing extends PaneWidths {
  enabled: boolean;
}

const automatic: Sizing = { enabled: false };
const storageKey = 't3x.workspace-shell:resizing';

function readSizing(): Sizing {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (typeof value?.enabled !== 'boolean') return automatic;
    return {
      enabled: value.enabled,
      sidebar: Number.isFinite(value.sidebar) && value.sidebar > 0 ? value.sidebar : undefined,
      chat:
        Number.isFinite(value.chat) && value.chat > 0 && value.chat < 1 ? value.chat : undefined,
    };
  } catch {
    return automatic;
  }
}

// A trial is private to Appearance. Once enabled, each finished drag is a preference.
export function usePaneSizing(persistent: boolean, previewingLayout = false) {
  const [saved, setSaved] = useState(automatic);
  const [trial, setTrial] = useState<Sizing | null>(null);
  useLayoutEffect(() => {
    if (persistent) setSaved(readSizing());
  }, [persistent]);

  function save(next: Sizing) {
    setSaved(next);
    if (!persistent) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Keep the current layout usable with browser storage disabled.
    }
  }

  const current = trial ?? saved;
  return {
    ...current,
    previewing: trial !== null,
    toggle: (enabled: boolean) =>
      setTrial(enabled === saved.enabled ? null : { ...saved, enabled }),
    resize: (widths: PaneWidths) => {
      const next = { ...current, ...widths };
      if (trial || previewingLayout) setTrial(next);
      else save(next);
    },
    apply: () => {
      if (trial) save(trial);
      setTrial(null);
    },
    cancel: () => setTrial(null),
  };
}

export type PaneSizing = ReturnType<typeof usePaneSizing>;
