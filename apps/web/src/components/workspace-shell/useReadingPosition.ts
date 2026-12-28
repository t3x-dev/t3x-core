import { type RefObject, useLayoutEffect, useRef } from 'react';

interface ChatPosition {
  bookmark?: RefObject<number | undefined>;
  jumpToLatest: RefObject<(() => void) | null>;
  onPosition: (atEnd: boolean, scrolled: boolean) => void;
}

// Keep a visible item in place when a column reflows. Hidden panes have no
// geometry, so a temporary zero-size observation must not erase the bookmark.
export function useReadingPosition(chat?: ChatPosition) {
  const followReplies = !!chat;
  const { bookmark, jumpToLatest, onPosition } = chat ?? {};
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = ref.current;
    const content = viewport?.firstElementChild;
    if (!viewport || !content) return;

    let anchor: Element | undefined;
    let offset = 0;
    let atEnd = followReplies && bookmark?.current === undefined;
    if (bookmark?.current !== undefined) viewport.scrollTop = bookmark.current;
    let lastTop = viewport.scrollTop;

    function remember() {
      if (!viewport?.clientHeight || !content) return;
      atEnd =
        followReplies && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 4;
      if (bookmark) bookmark.current = atEnd ? undefined : viewport.scrollTop;
      onPosition?.(atEnd, viewport.scrollTop !== lastTop);
      lastTop = viewport.scrollTop;
      if (atEnd) return;
      const top = viewport.getBoundingClientRect().top;
      anchor = Array.from(content.children).find(
        (item) => item.getBoundingClientRect().bottom > top
      );
      offset = anchor ? anchor.getBoundingClientRect().top - top : 0;
    }

    function restore() {
      if (!viewport?.clientHeight) return;
      if (atEnd) viewport.scrollTop = viewport.scrollHeight;
      else if (anchor?.isConnected) {
        viewport.scrollTop +=
          anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - offset;
      }
      // Resize, reply following and explicit jumps also dispatch scroll events.
      // Record their destination first so only independent movement reveals the thumb.
      lastTop = viewport.scrollTop;
      remember();
    }

    // Keyboard scrolling can deliver a few more frames even after a programmatic
    // scrollend. Ignore that tail, but always yield to fresh input immediately.
    let settleUntil = 0;
    function interrupt() {
      settleUntil = 0;
    }
    function scroll() {
      // An event that arrives after new content for a position set here is not a movement.
      const own = viewport?.scrollTop === lastTop;
      if (own || (settleUntil && performance.now() < settleUntil)) restore();
      else remember();
    }
    if (jumpToLatest) {
      jumpToLatest.current = () => {
        if (!atEnd) settleUntil = performance.now() + 200;
        atEnd = true;
        restore();
      };
      viewport.addEventListener('wheel', interrupt, { passive: true });
      viewport.addEventListener('pointerdown', interrupt);
      viewport.addEventListener('keydown', interrupt);
    }
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(viewport);
    observer.observe(content);
    viewport.addEventListener('scroll', scroll);
    return () => {
      if (jumpToLatest) jumpToLatest.current = null;
      observer.disconnect();
      viewport.removeEventListener('scroll', scroll);
      viewport.removeEventListener('wheel', interrupt);
      viewport.removeEventListener('pointerdown', interrupt);
      viewport.removeEventListener('keydown', interrupt);
    };
  }, [followReplies, bookmark, jumpToLatest, onPosition]);
  return ref;
}
