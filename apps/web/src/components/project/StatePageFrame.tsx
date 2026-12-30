'use client';

import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { TabsContent } from '@/components/ui/tabs';
import type { StateReading } from '@/hooks/commits/useStateReading';
import styles from './StatePageFrame.module.css';

export function StatePageFrame({
  children,
  view,
  reading,
}: {
  children: ReactNode;
  view: 'overview' | 'structure' | 'code';
  reading?: StateReading;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const activePanel = view === 'code' ? 'structure' : view;
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport || !reading) return;
    const { positions } = reading.state;
    const top = positions[view] ?? 0;
    viewport.scrollTop = top;
    let timer = 0;
    function remember() {
      if (!viewport || !reading) return;
      positions[view] = viewport.scrollTop;
      window.clearTimeout(timer);
      timer = window.setTimeout(reading.save, 180);
    }
    viewport.addEventListener('scroll', remember);
    window.addEventListener('pagehide', reading.save);
    return () => {
      viewport.removeEventListener('scroll', remember);
      window.removeEventListener('pagehide', reading.save);
      window.clearTimeout(timer);
    };
  }, [reading, view]);
  return (
    <div data-page-scroll className={styles.scroll} ref={scrollRef} data-testid="state-page-scroll">
      {(['overview', 'structure'] as const).map((panel) => (
        <TabsContent
          key={panel}
          value={panel}
          className={panel === activePanel ? `${styles.bounds} ${styles.content}` : undefined}
          ref={panel === activePanel ? topRef : undefined}
        >
          {panel === activePanel ? children : null}
        </TabsContent>
      ))}
    </div>
  );
}
