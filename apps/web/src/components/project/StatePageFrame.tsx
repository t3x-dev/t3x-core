'use client';

import { ArrowUp, GitBranch } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { TabsContent } from '@/components/ui/tabs';
import type { StateReading } from '@/hooks/commits/useStateReading';
import styles from './StatePageFrame.module.css';

export function StatePageFooter({
  projectName,
  branch,
  onBackToTop,
  alignWithPage = false,
}: {
  projectName: string;
  branch?: string;
  onBackToTop: () => void;
  alignWithPage?: boolean;
}) {
  return (
    <footer data-testid="state-page-footer" className={styles.footer}>
      <div
        className={`${styles.footerContent} ${alignWithPage ? styles.bounds : styles.footerInset}`}
      >
        <div className={styles.context}>
          <span className={styles.name} title={projectName}>
            {projectName}
          </span>
          {branch ? (
            <>
              <span aria-hidden="true">·</span>
              <span className={styles.branch} title={branch}>
                <GitBranch aria-hidden="true" />
                <span>{branch}</span>
              </span>
            </>
          ) : null}
        </div>
        <button type="button" onClick={onBackToTop}>
          Back to top <ArrowUp aria-hidden="true" />
        </button>
      </div>
    </footer>
  );
}

export function StatePageFrame({
  children,
  projectName,
  branch,
  view,
  reading,
}: {
  children: ReactNode;
  projectName: string;
  branch: string;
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
      <StatePageFooter
        alignWithPage
        projectName={projectName}
        branch={branch}
        onBackToTop={() => {
          scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
          topRef.current?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}
