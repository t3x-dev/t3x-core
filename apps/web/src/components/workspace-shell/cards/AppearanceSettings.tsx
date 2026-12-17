import { SlidersHorizontal } from 'lucide-react';
import { type RefObject, useId, useRef } from 'react';
import { type AppearanceState, appearances } from '../appearance';
import type { Appearance } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './AppearanceSettings.module.css';

export function AppearanceThumbnail({ variant }: { variant: Appearance }) {
  return (
    <svg className={styles.thumbnail} aria-hidden="true" viewBox="0 0 112 64">
      <g stroke="var(--stroke-default)" fill="var(--surface-card)" strokeWidth="1">
        <rect x=".5" y=".5" width="111" height="63" rx="6" fill="var(--surface-app)" />
        {variant === 'continuous' ? (
          <>
            <rect x="3" y="3" width="106" height="58" rx="3" stroke="none" />
            <path d="M48 3v58" />
          </>
        ) : variant === 'cards' ? (
          <>
            <rect x="5" y="5" width="40" height="54" rx="4" />
            <rect x="50" y="5" width="57" height="54" rx="4" />
          </>
        ) : (
          <path d="M50 55V10q0-5 5-5h18q5 0 5 5v5h25q4 0 4 4v36q0 4-4 4H54q-4 0-4-4Z" />
        )}
        <rect x="11" y="46" width="28" height="7" rx="3" />
      </g>
      <g fill="none" strokeLinecap="round">
        <path
          stroke="var(--text-tertiary)"
          strokeWidth="3.5"
          opacity=".65"
          d="M12 14h15M58 24h19"
        />
        <path stroke="var(--accent-commit)" strokeWidth="5" opacity=".23" d="M21 24h15" />
        <path stroke="var(--accent-commit)" strokeWidth="3.5" opacity=".7" d="M58 12h13" />
        <path
          stroke="var(--text-tertiary)"
          strokeWidth="3"
          opacity=".32"
          d="M12 33h23M12 39h17M64 34h30M64 41h22M64 48h27"
        />
        <path stroke="var(--teal)" strokeWidth="3" opacity=".6" d="M58 34h.1M58 41h.1M58 48h.1" />
      </g>
    </svg>
  );
}

export function AppearanceActions({
  appearance,
  applied,
  trial,
}: {
  appearance: AppearanceState;
  applied: RefObject<HTMLElement | null>;
  trial: RefObject<HTMLElement | null>;
}) {
  // Both actions remove or disable their own button.
  function cancel() {
    applied.current?.focus();
    appearance.cancel();
  }

  function apply() {
    trial.current?.focus();
    appearance.apply();
  }

  return (
    <div className={styles.actions}>
      <span>
        <span className={styles.optional}>仅本页生效，</span>刷新后重置。
      </span>
      <div>
        {appearance.previewing && (
          <button type="button" aria-label="取消试看" onClick={cancel}>
            取消<span className={styles.optional}>试看</span>
          </button>
        )}
        <button
          type="button"
          className={styles.apply}
          disabled={!appearance.previewing}
          onClick={apply}
        >
          应用到本页
        </button>
      </div>
    </div>
  );
}

export function AppearanceSettings({ appearance }: { appearance: AppearanceState }) {
  const group = useId();
  const reading = useReadingPosition();
  const applied = useRef<HTMLInputElement>(null);
  const trial = useRef<HTMLInputElement>(null);

  return (
    <ToolCard
      action={<AppearanceActions appearance={appearance} applied={applied} trial={trial} />}
    >
      <div className={styles.reading} ref={reading}>
        <div>
          <header>
            <h2>
              <SlidersHorizontal size={22} data-tone="purple" />
              外观设置
            </h2>
            <p>切换风格时保留对话和工具中的输入。</p>
          </header>
          {appearances.map(({ id, name, description, short }) => (
            <label key={id} className={styles.option}>
              <AppearanceThumbnail variant={id} />
              <strong>{name}</strong>
              <span className={styles.description} id={group + id}>
                <span>{description}</span>
                <span>{short}</span>
              </span>
              <span className={styles.state} id={group + id + '-state'}>
                {appearance.status(id)}
              </span>
              <input
                ref={
                  id === appearance.applied ? applied : id === appearance.shown ? trial : undefined
                }
                type="radio"
                name={group}
                value={id}
                aria-label={name}
                aria-describedby={`${group}${id} ${group}${id}-state`}
                checked={id === appearance.shown}
                onChange={() => appearance.show(id)}
              />
            </label>
          ))}
        </div>
      </div>
    </ToolCard>
  );
}
