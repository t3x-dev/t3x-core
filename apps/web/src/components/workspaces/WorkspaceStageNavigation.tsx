import { CheckCircle2, Pencil } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { markInteraction } from '@/utils/interactionTiming';
import styles from './WorkspaceStageHeader.module.css';

type Stage = 'compose' | 'review';

export function WorkspaceStageNavigation({
  mode,
  onModeChange,
  tabsId,
}: {
  mode?: Stage;
  onModeChange: (mode: Stage) => void;
  tabsId?: string;
}) {
  function handleKey(event: KeyboardEvent<HTMLButtonElement>, stage: Stage) {
    let next: Stage;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        next = stage === 'compose' ? 'review' : 'compose';
        break;
      case 'Home':
        next = 'compose';
        break;
      case 'End':
        next = 'review';
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next === stage) return;
    const target = event.currentTarget.ownerDocument.getElementById(`${tabsId}-tab-${next}`);
    target?.focus();
    target?.click();
  }

  const buttons = (['compose', 'review'] as const).map((stage) => {
    const content =
      stage === 'compose' ? (
        <>
          <Pencil aria-hidden="true" /> Compose
        </>
      ) : (
        <>
          <CheckCircle2 aria-hidden="true" /> Draft preview
        </>
      );
    const activate = () => {
      if (stage === 'review' && mode !== stage) markInteraction('review', 'click');
      onModeChange(stage);
    };
    return tabsId ? (
      <button
        aria-controls={`${tabsId}-panel-${stage}`}
        aria-selected={mode === stage}
        id={`${tabsId}-tab-${stage}`}
        key={stage}
        onClick={activate}
        onKeyDown={(event) => handleKey(event, stage)}
        role="tab"
        tabIndex={mode === stage ? 0 : -1}
        type="button"
      >
        {content}
      </button>
    ) : (
      <button key={stage} onClick={activate} type="button">
        {content}
      </button>
    );
  });
  return tabsId ? (
    <div aria-label="Workspace stage" className={styles.navigation} role="tablist">
      {buttons}
    </div>
  ) : (
    <fieldset aria-label="Workspace stage" className={styles.navigation}>
      {buttons}
    </fieldset>
  );
}
