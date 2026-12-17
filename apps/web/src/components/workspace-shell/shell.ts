import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type Appearance = 'continuous' | 'cards' | 'inset';

export interface ClosePrompt {
  description: string;
  keepLabel: string;
  discardLabel: string;
  onDiscard?: () => void;
}

export interface Tool {
  id: string;
  label: string;
  group?: string;
  icon: LucideIcon;
  tone: 'blue' | 'purple' | 'teal' | 'orange';
  closePrompt?: (hasInput: boolean) => ClosePrompt | undefined;
  render: (actions: {
    openTool: (id: string) => void;
    onDirtyChange: (dirty: boolean) => void;
  }) => ReactNode;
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
  | { type: 'open' | 'close'; id: string }
  | { type: 'side'; side: Side }
  | { type: 'collapse' | 'expand' | 'restore' };

export function layoutReducer(state: Layout, action: Action): Layout {
  switch (action.type) {
    case 'open':
      return {
        space: state.space === 'focus' ? 'focus' : 'split',
        side: 'tools',
        active: action.id,
        tabs: state.tabs.includes(action.id) ? state.tabs : [...state.tabs, action.id],
      };
    case 'close': {
      const index = state.tabs.indexOf(action.id);
      if (index === -1) return state;
      const tabs = state.tabs.filter((id) => id !== action.id);
      if (!tabs.length) return initialLayout;
      const active = state.active === action.id ? tabs[Math.max(0, index - 1)] : state.active;
      return { ...state, tabs, active };
    }
    case 'side':
      return state.side === action.side ? state : { ...state, side: action.side };
    case 'collapse':
      return { ...state, space: 'chat', side: 'chat' };
    case 'expand':
      return { ...state, space: 'focus', side: 'tools' };
    case 'restore':
      return { ...state, space: 'split', side: 'tools' };
  }
}
