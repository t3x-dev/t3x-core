import { ArrowDown } from 'lucide-react';
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { useShellCopy } from './copy';
import styles from './Shell.module.css';
import { useReadingPosition } from './useReadingPosition';

export function ChatHistory({
  name,
  bookmark,
  jumpToLatest,
  children,
}: {
  name: string;
  bookmark?: RefObject<number | undefined>;
  jumpToLatest: RefObject<(() => void) | null>;
  children: ReactNode;
}) {
  const copy = useShellCopy();
  const [atEnd, setAtEnd] = useState(true);
  const [scrolling, setScrolling] = useState(false);
  const [nearEdge, setNearEdge] = useState(false);
  const idle = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(idle.current), []);
  const onPosition = useCallback((latest: boolean, scrolled: boolean) => {
    setAtEnd(latest);
    if (!scrolled) return;
    setScrolling(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setScrolling(false), 800);
  }, []);
  const history = useReadingPosition({ bookmark, jumpToLatest, onPosition });

  return (
    <div className={styles.historyArea}>
      <div
        ref={history}
        className={styles.history}
        role="log"
        aria-label={name}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the chat independently.
        tabIndex={0}
        data-show-scrollbar={scrolling || nearEdge || undefined}
        onPointerMove={(event) => {
          if (event.pointerType !== 'touch') {
            setNearEdge(event.currentTarget.getBoundingClientRect().right - event.clientX <= 18);
          }
        }}
        onPointerLeave={() => setNearEdge(false)}
      >
        <div className={styles.messages}>{children}</div>
      </div>
      {!atEnd && (
        <button
          type="button"
          className={styles.latest}
          title={copy.jumpToLatest}
          aria-label={copy.jumpToLatest}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            jumpToLatest.current?.();
            if (document.activeElement === event.currentTarget)
              history.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDown size={17} />
        </button>
      )}
    </div>
  );
}
