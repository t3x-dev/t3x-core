/**
 * Local Auth Session Utilities
 *
 * Non-secret browser session presentation state.
 * The actual Session credential lives only in an HttpOnly cookie owned by the BFF.
 */
const USER_STORAGE_KEY = 't3x-user';
const USER_CHANGE_EVENT = 't3x:session-user-changed';
const READ_INVALIDATED_EVENT = 't3x:session-reads-invalidated';
export const DRAFT_SAVE_PREFIX = 't3x:draft-save:';
const DECISION_RECOVERY_PREFIX = 't3x:review-decision:';
export const MANUAL_SAVE_PREFIX = 't3x:workspace-manual-save:';
export function clearManualSaveRecovery(keepSession?: string) {
  clearSessionKeys(MANUAL_SAVE_PREFIX, keepSession && MANUAL_SAVE_PREFIX + keepSession + ':');
}

export const WORKSPACE_TAB_PREFIX = 't3x.workspace-shell:tabs:';

export function decisionRecoveryPrefix(session: string) {
  return DECISION_RECOVERY_PREFIX + session + ':';
}

export function clearDecisionRecovery(keepSession?: string) {
  clearSessionKeys(DECISION_RECOVERY_PREFIX, keepSession && decisionRecoveryPrefix(keepSession));
}

function clearSessionKeys(prefix: string, keepPrefix?: string) {
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(prefix) && !(keepPrefix && key.startsWith(keepPrefix)))
        window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage can be disabled. Session invalidation must still reach mounted readers.
  }
}

let readEpoch = 0;
if (typeof window !== 'undefined') {
  window.addEventListener(READ_INVALIDATED_EVENT, () => {
    readEpoch += 1;
    clearDecisionRecovery();
    clearManualSaveRecovery();
    clearSessionKeys(WORKSPACE_TAB_PREFIX);
    clearSessionKeys(DRAFT_SAVE_PREFIX);
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== USER_STORAGE_KEY && event.key !== null) return;
    if (event.storageArea !== window.localStorage) return;
    if (event.key === USER_STORAGE_KEY && event.oldValue && event.newValue) {
      try {
        const oldId = JSON.parse(event.oldValue)?.id;
        if (oldId && oldId === JSON.parse(event.newValue)?.id) return;
      } catch {
        // Invalidate when an account change cannot be ruled out.
      }
    }
    invalidateSessionReads();
  });
}

export function getSessionReadEpoch(): number {
  return readEpoch;
}

export function invalidateSessionReads(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(READ_INVALIDATED_EVENT));
}

export function subscribeSessionReadInvalidation(callback: () => void): () => void {
  window.addEventListener(READ_INVALIDATED_EVENT, callback);
  return () => window.removeEventListener(READ_INVALIDATED_EVENT, callback);
}

export function subscribeSessionUser(onStoreChange: () => void): () => void {
  window.addEventListener(USER_CHANGE_EVENT, onStoreChange);
  window.addEventListener('storage', onStoreChange);
  return () => {
    window.removeEventListener(USER_CHANGE_EVENT, onStoreChange);
    window.removeEventListener('storage', onStoreChange);
  };
}

/** The stored text, which stays the same value until the person changes. */
export function getSessionUserSnapshot(): string | null {
  try {
    return localStorage.getItem(USER_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getSessionUserId(): string | null {
  return getSessionUser()?.id || null;
}

// ============================================================
// Session User (localStorage)
// ============================================================

export interface SessionUser {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url?: string | null;
}

/**
 * Store user profile in localStorage after login/register.
 */
export function setSessionUser(user: SessionUser): void {
  if (typeof window === 'undefined') return;
  const previousId = getSessionUserId();
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event(USER_CHANGE_EVENT));
  if (getSessionUserId() !== previousId) invalidateSessionReads();
}

/**
 * Read user profile from localStorage.
 */
export function getSessionUser(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

/**
 * Clear non-secret presentation state after the BFF has cleared its HttpOnly cookie.
 */
export function clearSession(): void {
  localStorage.removeItem(USER_STORAGE_KEY);
  window.dispatchEvent(new Event(USER_CHANGE_EVENT));
  invalidateSessionReads();
  window.location.href = '/login';
}
