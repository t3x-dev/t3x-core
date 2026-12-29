import { type ReactNode, useLayoutEffect, useState } from 'react';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import { english as copy } from './copy';
import styles from './Shell.module.css';
import type { Tool } from './shell';
import { ToolCard } from './ToolCard';

type Actions = Parameters<Tool['render']>[0];

// Render inside the boundary, so a failure in one card never takes the chat with it.
function ToolContent({ tool, actions }: { tool: Tool; actions: Actions }): ReactNode {
  return tool.render(actions);
}

export function ToolPanel({
  visible,
  tool,
  actions,
}: {
  visible: boolean;
  tool: Tool;
  actions: Actions;
}) {
  const [attempt, setAttempt] = useState(0);
  // Load a card when it is first shown. After that it keeps its input and scroll position.
  const [visited, setVisited] = useState(visible);
  useLayoutEffect(() => {
    if (visible) setVisited(true);
  }, [visible]);
  if (!visible && !visited) return null;
  return (
    <ErrorBoundary
      key={attempt}
      fallback={
        <ToolCard
          title={tool.label}
          action={
            <button type="button" className={styles.retry} onClick={() => setAttempt(attempt + 1)}>
              {copy.retry}
            </button>
          }
        >
          <p role="alert">{copy.failedTool}</p>
        </ToolCard>
      }
    >
      <ToolContent tool={tool} actions={actions} />
    </ErrorBoundary>
  );
}
