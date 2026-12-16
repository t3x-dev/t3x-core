import { useLayoutEffect, useRef } from 'react';

// Keep a visible item in place when a column reflows. Hidden panes have no
// geometry, so a temporary zero-size observation must not erase the bookmark.
export function useReadingPosition(followReplies = false) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = ref.current;
    const content = viewport?.firstElementChild;
    if (!viewport || !content) return;

    let anchor: Element | undefined;
    let offset = 0;
    let atEnd = followReplies;

    function remember() {
      if (!viewport?.clientHeight || !content) return;
      atEnd =
        followReplies && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 4;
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
      remember();
    }

    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(viewport);
    observer.observe(content);
    viewport.addEventListener('scroll', remember);
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', remember);
    };
  }, [followReplies]);
  return ref;
}
