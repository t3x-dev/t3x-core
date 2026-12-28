import { useLayoutEffect, useState } from 'react';

interface PaneWidths {
  sidebar?: number; // pixels
  chat?: number; // fraction of the space shared by the chat and the panel
}

const storageKey = 't3x.workspace-shell:resizing';

function readSizing(): PaneWidths {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return {
      sidebar: Number.isFinite(value?.sidebar) && value.sidebar > 0 ? value.sidebar : undefined,
      chat:
        Number.isFinite(value?.chat) && value.chat > 0 && value.chat < 1 ? value.chat : undefined,
    };
  } catch {
    return {};
  }
}

/** The widths a person dragged, kept in this browser. */
export function usePaneSizing() {
  const [widths, setWidths] = useState<PaneWidths>({});
  useLayoutEffect(() => setWidths(readSizing()), []);
  return {
    ...widths,
    resize: (changed: PaneWidths) => {
      const next = { ...widths, ...changed };
      setWidths(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Keep the current widths usable with browser storage disabled.
      }
    },
  };
}
