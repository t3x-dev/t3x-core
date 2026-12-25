import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { useShellCopy } from './copy';
import type { PaneSizing } from './paneSizing';
import styles from './Shell.module.css';
import type { Appearance, Layout } from './shell';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

interface DividerProps {
  label: string;
  className: string;
  min: number;
  max: number;
  value: number;
  onResize: (value?: number) => void;
  // A centered sidebar and chat move as a unit until they fill the row.
  centeredSlack?: number;
  property: string;
}

function PaneDivider({
  label,
  className,
  min,
  max,
  value,
  onResize,
  centeredSlack = 0,
  property,
}: DividerProps) {
  const copy = useShellCopy();
  const handle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const parent = handle.current?.parentElement;
    return () => {
      parent?.style.removeProperty(property);
    };
  }, [property]);
  const drag = useRef<{ id: number; x: number; start: number; next?: number } | null>(null);

  return (
    // biome-ignore lint/a11y/useSemanticElements: this separator is an interactive splitter.
    <button
      ref={handle}
      type="button"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      title={copy.resizeHelp}
      className={`${styles.divider} ${className}`}
      onDoubleClick={() => onResize()}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 1 : 10;
        const next = { ArrowLeft: value - step, ArrowRight: value + step, Home: min, End: max }[
          event.key
        ];
        if (typeof next !== 'number') return;
        event.preventDefault();
        onResize(clamp(next, min, max));
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, start: value };
      }}
      onPointerMove={(event) => {
        const origin = drag.current;
        if (!origin || origin.id !== event.pointerId) return;
        const delta = event.clientX - origin.x;
        // Centering splits spare room equally between the two outer margins.
        const edge = origin.start + Math.max(0, centeredSlack - origin.start) / 2 + delta;
        origin.next = clamp(edge - Math.max(0, centeredSlack - edge), min, max);
        // Keep high-frequency moves out of React and storage. Commit on release.
        event.currentTarget.parentElement?.style.setProperty(property, `${origin.next}px`);
        event.currentTarget.setAttribute('aria-valuenow', String(Math.round(origin.next)));
      }}
      onPointerUp={(event) => {
        const origin = drag.current;
        if (!origin || origin.id !== event.pointerId) return;
        if (origin.next !== undefined) onResize(origin.next);
        drag.current = null;
        event.currentTarget.parentElement?.style.removeProperty(property);
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        drag.current = null;
        event.currentTarget.parentElement?.style.removeProperty(property);
        event.currentTarget.setAttribute('aria-valuenow', String(Math.round(value)));
      }}
    />
  );
}

// Keep the visibility decision in sync with the workspace container query.
const singlePane = (width: number) => width > 0 && width <= 720;

export function usePanelLayout(
  sizing: PaneSizing | undefined,
  appearance: Appearance,
  space: Layout['space'],
  sidebarOpen: boolean
) {
  const copy = useShellCopy();
  const ref = useRef<HTMLElement>(null);
  const resizable = !!sizing?.enabled;
  const [{ width, viewport }, setSize] = useState({ width: 0, viewport: 0 });
  useLayoutEffect(() => {
    const shell = ref.current;
    if (!shell) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      // Even with dragging off, the shell can switch to one visible pane.
      setSize((previous) => {
        if (!resizable && singlePane(previous.width) === singlePane(width)) return previous;
        const viewport = window.innerWidth;
        if (previous.width === width && previous.viewport === viewport) return previous;
        return { width, viewport };
      });
    });
    observer.observe(shell);
    return () => observer.disconnect();
  }, [resizable]);
  const narrow = singlePane(width);
  if (!sizing?.enabled || !width) return { ref, narrow };

  const docked = sidebarOpen && viewport >= 1000;
  const gap = appearance === 'continuous' ? 0 : viewport <= 960 ? 12 : 16;
  const dockGap = appearance === 'inset' || (appearance === 'cards' && space === 'focus') ? gap : 0;
  const split = space === 'split' && !narrow && (!docked || width >= 200 + dockGap + 640 + gap);
  const sidebarMax = Math.max(200, Math.min(480, width - dockGap - (split ? 640 + gap : 320)));
  const sidebar = Math.round(
    clamp(sizing.sidebar ?? clamp(viewport * 0.19, 230, 284), 200, sidebarMax)
  );
  const available = width - (docked ? sidebar + dockGap : 0) - gap;
  const chat = clamp(available * (sizing.chat ?? 0.42), 300, available - 340);
  return {
    ref,
    narrow,
    style: {
      '--custom-sidebar': `${sidebar}px`,
      '--chat-share': sizing.chat ?? 0.42,
      '--dock-gap': `${dockGap}px`,
    } as CSSProperties,
    sidebar: docked && (
      <PaneDivider
        label={copy.resizeSidebar}
        className={styles.sidebarDivider}
        min={200}
        max={sidebarMax}
        value={sidebar}
        property="--drag-sidebar"
        centeredSlack={
          space === 'chat' && appearance !== 'continuous' ? Math.max(0, width - dockGap - 800) : 0
        }
        onResize={(sidebar) => sizing.resize({ sidebar })}
      />
    ),
    divider: split && (
      <PaneDivider
        label={copy.resizeChat}
        className={styles.chatDivider}
        min={300}
        max={Math.floor(available - 340)}
        value={chat}
        property="--drag-chat"
        onResize={(value) =>
          sizing.resize({ chat: value === undefined ? undefined : value / available })
        }
      />
    ),
  };
}
