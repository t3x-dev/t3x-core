import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type Appearance = 'continuous' | 'cards' | 'inset';

export interface ClosePrompt {
  description: string;
  keepLabel: string;
  discardLabel: string;
  onDiscard?: () => void;
  confirm?: { label: string; disabled?: boolean; onConfirm: () => void | boolean };
}

// A menu action may change its destination. A tab keeps the exact target it opened.
export interface ToolEntry {
  section: 'common' | 'current' | 'settings' | 'more' | 'search';
  label?: string;
  keywords?: string;
}

export interface TabCaption {
  label: string;
  detail: string;
}

export interface Tool {
  id: string;
  label: string;
  /** An optional version label for distinguishing open tabs with the same menu title. */
  tabLabel?: string;
  /** Compact field context for the strip only. Keep full labels for navigation and lookup. */
  fieldTab?:
    | { path: string; mode: 'edit'; pending: boolean }
    | { path: string; mode: 'read'; version?: string };
  aliases?: string[];
  suggestedBy?: string;
  /** Read-only, versioned views can outlive their picker entry while open. */
  pinnedRead?: boolean;
  entries?: ToolEntry[];
  /** A fixed place in the panel's navigation. The count says how much is waiting there. */
  nav?: { label: string; count?: number };
  icon: LucideIcon;
  tone: 'blue' | 'purple' | 'teal' | 'orange';
  closePrompt?: (hasInput: boolean) => ClosePrompt | undefined;
  render: (actions: {
    openTool: (id: string) => void;
    onDirtyChange: (dirty: boolean) => void;
    /** Derived after a verified read. Does not replace the tab's target or saved identifier. */
    showCaption?: (caption?: TabCaption) => void;
  }) => ReactNode;
}

export function resolveTool(tools: Tool[], reference: string) {
  const exact = tools.find((tool) => tool.id === reference);
  if (exact) return exact;
  const matches = tools.filter((tool) => tool.aliases?.includes(reference));
  return matches.length === 1 ? matches[0] : undefined;
}

export interface Message {
  id: string;
  author: 'user' | 'assistant';
  text: string;
  references?: string[];
}

export interface Thread {
  id: string;
  name: string;
  messages: Message[];
  pinned?: boolean;
}

export interface ThreadProject {
  id: string;
  name: string;
  threads: Thread[];
}

export type Side = 'chat' | 'tools';

export interface Layout {
  space: 'chat' | 'split' | 'focus';
  side: Side;
  tabs: string[];
  active: string | null;
}

export const initialLayout: Layout = { space: 'chat', side: 'chat', tabs: [], active: null };

type Action =
  | { type: 'open'; id: string; replace?: string }
  | { type: 'close'; id: string; returnTo?: string | null }
  | { type: 'side'; side: Side }
  | { type: 'conversation'; recent?: string }
  | { type: 'collapse' | 'expand' | 'restore' };

export function layoutReducer(state: Layout, action: Action): Layout {
  switch (action.type) {
    case 'open': {
      const { id, replace } = action;
      let tabs = state.tabs;
      if (replace && tabs.includes(replace) && replace !== id) {
        tabs = tabs.includes(id)
          ? tabs.filter((tab) => tab !== replace)
          : tabs.map((tab) => (tab === replace ? id : tab));
      } else if (!tabs.includes(id)) {
        tabs = [...tabs, id];
      }
      return {
        space: state.space === 'focus' ? 'focus' : 'split',
        side: 'tools',
        active: id,
        tabs,
      };
    }
    case 'close': {
      const index = state.tabs.indexOf(action.id);
      if (index === -1) return state;
      const tabs = state.tabs.filter((id) => id !== action.id);
      if (!tabs.length) return initialLayout;
      const fallback =
        action.returnTo && tabs.includes(action.returnTo)
          ? action.returnTo
          : tabs[Math.max(0, index - 1)];
      const active = state.active === action.id ? fallback : state.active;
      return { ...state, tabs, active };
    }
    case 'side':
      return state.side === action.side ? state : { ...state, side: action.side };
    case 'conversation':
      return {
        ...state,
        active: action.recent && state.tabs.includes(action.recent) ? action.recent : state.active,
        space: state.space === 'focus' ? 'split' : state.space,
        side: 'chat',
      };
    case 'collapse':
      return { ...state, space: 'chat', side: 'chat' };
    case 'expand':
      return { ...state, space: 'focus', side: 'tools' };
    case 'restore':
      return { ...state, space: 'split', side: 'tools' };
  }
}
