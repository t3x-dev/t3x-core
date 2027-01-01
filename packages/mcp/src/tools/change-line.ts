import type { TransitionProtocolValue, WorkspaceAuthoringCard } from '@t3x-dev/api-client';

const MAX_VALUE = 160;

function shown(value: TransitionProtocolValue) {
  const plain = (typeof value === 'string' ? value : JSON.stringify(value)).replace(/\s+/g, ' ');
  return plain.length > MAX_VALUE ? `${plain.slice(0, MAX_VALUE - 1)}…` : plain;
}

const MAX_LINES = 40;

/** A chat needs the first changes and the number. The page shows all of them. */
export function changeLines(lines: string[]) {
  return {
    changes: lines.slice(0, MAX_LINES),
    ...(lines.length > MAX_LINES
      ? { more_changes: lines.length - MAX_LINES, all_changes: 'On the page, or with t3x_read.' }
      : {}),
  };
}

/** One change as plain text, with the same three signs as the web app. */
export function changeLine({
  path,
  before,
  after,
}: Pick<WorkspaceAuthoringCard, 'path' | 'before' | 'after'>) {
  const place = path || 'Document';
  if (before === undefined && after !== undefined) return `+ ${place}: ${shown(after)}`;
  if (after === undefined && before !== undefined) return `- ${place}: ${shown(before)}`;
  if (before === undefined || after === undefined) return `~ ${place}`;
  return `~ ${place}: ${shown(before)} → ${shown(after)}`;
}
