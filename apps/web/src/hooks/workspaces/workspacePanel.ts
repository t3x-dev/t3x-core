import { WORKSPACE_TAB_PREFIX } from '@/infrastructure/session';

// Store addresses only. A card must resolve its own version against live data.
export function readPanel(key: string): string[] {
  try {
    const stack: unknown = JSON.parse(sessionStorage.getItem(WORKSPACE_TAB_PREFIX + key) ?? '[]');
    return Array.isArray(stack) && stack.every((id) => typeof id === 'string' && id)
      ? [...new Set<string>(stack)]
      : [];
  } catch {
    // Start with a closed panel when the browser cannot restore the session.
    return [];
  }
}

export function rememberPanel(key: string, stack: string[]) {
  try {
    const address = WORKSPACE_TAB_PREFIX + key;
    if (!stack.length) sessionStorage.removeItem(address);
    else sessionStorage.setItem(address, JSON.stringify(stack));
  } catch {
    // The panel remains usable without browser storage.
  }
}
