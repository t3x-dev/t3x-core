import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** One thing the panel can show. The chat, the Draft and other cards open it by its id. */
export interface Tool {
  id: string;
  /** The panel and the card in chat use the same name. */
  label: string;
  aliases?: string[];
  /** A versioned read stays available while it is open, after the live list has moved on. */
  pinnedRead?: boolean;
  /** Stays loaded while something else is showing, so work in progress keeps its result. */
  keep?: boolean;
  /** A new reply never replaces this one. The person is using it. */
  hold?: boolean;
  icon: LucideIcon;
  tone: 'blue' | 'purple' | 'teal' | 'orange';
  render: (actions: { openTool: (id: string) => void }) => ReactNode;
}

export function resolveTool(tools: Tool[], reference: string) {
  const exact = tools.find((tool) => tool.id === reference);
  if (exact) return exact;
  const matches = tools.filter((tool) => tool.aliases?.includes(reference));
  return matches.length === 1 ? matches[0] : undefined;
}

export interface Thread {
  id: string;
  name: string;
  pinned?: boolean;
}

export type Side = 'chat' | 'panel';

export interface Layout {
  /** What the panel shows, last. The ones before it are where Back leads. Empty when closed. */
  stack: string[];
  side: Side;
}

export const closedPanel: Layout = { stack: [], side: 'chat' };

/** Something pressed in the chat starts again. Something pressed in the panel goes deeper. */
export function openIn({ stack }: Layout, id: string, deeper: boolean): Layout {
  const at = stack.indexOf(id);
  return {
    stack: !deeper ? [id] : at < 0 ? [...stack, id] : stack.slice(0, at + 1),
    side: 'panel',
  };
}
