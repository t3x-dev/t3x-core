/**
 * Shared store types and accessors.
 *
 * Types and helpers used by multiple Zustand stores live here
 * to avoid cross-store imports.
 */

// ── Notification callback ──────────────────────────────────────────────────

/** Callback shape used by stores to surface toast/snackbar messages to the UI. */
export type NotifyCallback = (message: string, type: 'success' | 'error' | 'warning') => void;
