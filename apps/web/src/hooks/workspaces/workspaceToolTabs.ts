import { WORKSPACE_TAB_PREFIX } from '@/infrastructure/session';

// Store addresses only. A card must resolve its own version against live data.
export function readTabSession(key: string) {
  try {
    const raw = sessionStorage.getItem(WORKSPACE_TAB_PREFIX + key);
    if (!raw) return;
    const { tabs, active, previous } = JSON.parse(raw);
    if (!Array.isArray(tabs) || !tabs.length || !tabs.every((id) => typeof id === 'string' && id))
      return;
    const unique = [...new Set<string>(tabs)];
    return {
      tabs: unique,
      active: unique.includes(active) ? (active as string) : unique[0],
      previous: unique.includes(previous) ? (previous as string) : null,
    };
  } catch {
    // Fall back to normal entry when the browser cannot restore the session.
  }
}

export function rememberTabs(
  key: string,
  tabs: string[],
  active: string | null,
  previous: string | null
) {
  try {
    const address = WORKSPACE_TAB_PREFIX + key;
    if (!tabs.length) sessionStorage.removeItem(address);
    else sessionStorage.setItem(address, JSON.stringify({ tabs, active, previous }));
  } catch {
    // The in-memory shell remains usable without browser storage.
  }
}
