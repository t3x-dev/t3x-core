// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatHistory } from '@/components/workspace-shell/ChatHistory';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function openHistory(savedTop?: number) {
  vi.useFakeTimers();
  let resize: () => void;
  vi.stubGlobal(
    'ResizeObserver',
    class extends ResizeObserver {
      constructor(notify: ResizeObserverCallback) {
        super(notify);
        resize = () => notify([], this);
      }
    }
  );
  const bookmark = { current: savedTop };
  const jumpToLatest = createRef<() => void>();
  render(
    <ChatHistory name="Notes" bookmark={bookmark} jumpToLatest={jumpToLatest}>
      <p>First message</p>
      <p>Reply</p>
    </ChatHistory>
  );
  const log = screen.getByRole('log', { name: 'Notes' });
  // jsdom has no layout. Clamp scrollTop like a browser and deliver the scroll
  // event after resizing so it can also exercise programmatic scrolling.
  let top = log.scrollTop;
  let height = 800;
  Object.defineProperties(log, {
    clientHeight: { value: 200 },
    scrollHeight: { get: () => height },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.max(0, Math.min(value, height - log.clientHeight));
      },
    },
  });
  function resizeTo(next: number) {
    height = next;
    act(() => resize());
    fireEvent.scroll(log);
  }
  resizeTo(height);
  return { log, bookmark, resizeTo };
}

describe('Workspace Shell chat scrolling', () => {
  it('follows replies silently and lets the reader pause and resume following', () => {
    const { log, bookmark, resizeTo } = openHistory();
    const latest = { name: 'Scroll to latest message' };
    expect(log.scrollTop).toBe(600);
    resizeTo(900);
    expect(log.scrollTop).toBe(700);
    expect(log).not.toHaveAttribute('data-show-scrollbar');
    expect(screen.queryByRole('button', latest)).toBeNull();

    log.scrollTop = 110;
    fireEvent.scroll(log);
    expect(log).toHaveAttribute('data-show-scrollbar');
    expect(bookmark.current).toBe(110);
    act(() => vi.advanceTimersByTime(800));
    resizeTo(1100);
    expect(log.scrollTop).toBe(110);
    expect(log).not.toHaveAttribute('data-show-scrollbar');
    const button = screen.getByRole('button', latest);
    button.focus();
    fireEvent.click(button);
    // An earlier Page Up animation can deliver another scroll after the jump.
    log.scrollTop -= 30;
    fireEvent.scroll(log);
    expect(log).toHaveFocus();
    expect(log.scrollTop).toBe(900);
    expect(bookmark.current).toBeUndefined();
    expect(screen.queryByRole('button', latest)).toBeNull();
    resizeTo(1200);
    expect(log.scrollTop).toBe(1000);
    expect(log).not.toHaveAttribute('data-show-scrollbar');
    fireEvent.wheel(log, { deltaY: -80 });
    log.scrollTop -= 80;
    fireEvent.scroll(log);
    expect(log.scrollTop).toBe(920);
    expect(log).toHaveAttribute('data-show-scrollbar');
  });

  it('restores a bookmark quietly and shows the thumb only near the right edge on hover', () => {
    const { log } = openHistory(120);
    expect(log.scrollTop).toBe(120);
    expect(screen.getByRole('button', { name: 'Scroll to latest message' })).toBeVisible();
    vi.spyOn(log, 'getBoundingClientRect').mockReturnValue({ right: 500 } as DOMRect);
    fireEvent.pointerMove(log, { pointerType: 'mouse', clientX: 240 });
    expect(log).not.toHaveAttribute('data-show-scrollbar');
    fireEvent.pointerMove(log, { pointerType: 'mouse', clientX: 490 });
    expect(log).toHaveAttribute('data-show-scrollbar');
    fireEvent.pointerLeave(log);
    expect(log).not.toHaveAttribute('data-show-scrollbar');
    fireEvent.pointerMove(log, { pointerType: 'touch', clientX: 490 });
    expect(log).not.toHaveAttribute('data-show-scrollbar');
  });
});
