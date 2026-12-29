// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useComposerLayout } from '@/components/workspace-shell/live/useComposerLayout';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Editor({ value, composing = false }: { value: string; composing?: boolean }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { dock, extras, slot, probe } = useComposerLayout(input, undefined, value, composing);
  return (
    <div>
      <form>
        <div ref={extras} />
        <div ref={dock} data-testid="dock">
          <textarea value={value} readOnly ref={input} style={{ lineHeight: '21px' }} />
          <textarea
            ref={probe}
            aria-hidden="true"
            inert
            tabIndex={-1}
            readOnly
            data-testid="probe"
          />
          <div ref={slot} data-testid="slot" />
        </div>
      </form>
    </div>
  );
}

function openEditor() {
  let notify: () => void;
  vi.stubGlobal(
    'ResizeObserver',
    class extends ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        super(callback);
        notify = () => callback([], this);
      }
    }
  );
  const { rerender } = render(<Editor value="" />);
  const input = screen.getByRole<HTMLTextAreaElement>('textbox');
  const dock = screen.getByTestId('dock');
  const slot = screen.getByTestId('slot');
  const probe = screen.getByTestId<HTMLTextAreaElement>('probe');

  // jsdom has no text layout. Give the compact slot 10 cells and the full row
  // 20, keeping measurement independent of the live textarea's current height.
  let width = 100;
  dock.style.setProperty('--tool', '32px');
  dock.style.setProperty('--inset', '5px');
  dock.getBoundingClientRect = () => new DOMRect(0, 0, 210, 32);
  slot.getBoundingClientRect = () => new DOMRect(40, 0, width, 0);
  Object.defineProperty(input.form?.parentElement, 'clientHeight', { value: 600 });
  Object.defineProperty(probe, 'scrollHeight', {
    get() {
      const cells = parseFloat(probe.style.width) / 10;
      return probe.value
        .split('\n')
        .reduce((height, line) => height + Math.max(1, Math.ceil(line.length / cells)) * 21, 0);
    },
  });
  const resize = (next: number) => {
    width = next;
    act(() => notify());
  };
  resize(width);
  const set = (value: string, composing = false) =>
    rerender(<Editor value={value} composing={composing} />);
  const size = () => [dock.dataset.composerLayout, dock.style.getPropertyValue('--field')];
  return { dock, input, resize, set, size };
}

describe('Workspace chat input layout', () => {
  it('uses compact overflow for entry, then only the full width for soft wrapping', () => {
    const { set, size } = openEditor();
    set('a'.repeat(10));
    expect(size()).toEqual(['single-line', '21px']);
    set('a'.repeat(11));
    expect(size()).toEqual(['multi-line', '21px']);
    set('a'.repeat(21));
    expect(size()).toEqual(['multi-line', '42px']);
    set('a');
    expect(size()).toEqual(['multi-line', '21px']);
  });

  it('retains the live selection through resizing, including temporarily hidden panes', () => {
    const { set, resize, size, input } = openEditor();
    set('12345678');
    input.setSelectionRange(2, 5);
    resize(0);
    resize(70);
    expect(size()).toEqual(['multi-line', '21px']);
    resize(110);
    expect(size()).toEqual(['multi-line', '21px']);
    expect(screen.getByRole('textbox')).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5]);
  });

  it('keeps trailing newlines and waits for composition to finish before collapsing whitespace', () => {
    const { set, size, input } = openEditor();
    set('字\n');
    expect(size()).toEqual(['multi-line', '42px']);
    set(' ', true);
    expect(size()).toEqual(['multi-line', '21px']);
    set(' ');
    expect(size()).toEqual(['single-line', '21px']);
    expect(input).toHaveValue(' ');
    set('\n \t');
    expect(size()).toEqual(['single-line', '21px']);
    expect(input).toHaveValue('\n \t');
    set('');
    expect(input).toHaveValue('');
  });

  it('caps long text, then shrinks by line without leaving the editor scrolled', () => {
    const { set, input, size } = openEditor();
    set('pasted\n'.repeat(20));
    expect(size()).toEqual(['multi-line', '210px']);
    expect(input).toHaveAttribute('data-scroll');
    input.scrollTop = 60;
    set('a\nb\nc');
    expect(size()).toEqual(['multi-line', '63px']);
    expect(input).not.toHaveAttribute('data-scroll');
    expect(input.scrollTop).toBe(0);
    set('a\nb');
    expect(size()).toEqual(['multi-line', '42px']);
    set('');
    expect(size()).toEqual(['single-line', '21px']);
  });

  it('continues from the visible frame when another line interrupts expansion', ({
    onTestFinished,
  }) => {
    const { dock, input, set } = openEditor();
    Object.defineProperty(document, 'timeline', {
      configurable: true,
      value: { currentTime: 125 },
    });
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'timeline');
    });
    const animate = vi.fn(() => ({
      playState: 'running',
      currentTime: 60,
      startTime: null,
      cancel: vi.fn(),
    }));
    Object.assign(dock, { animate });
    Object.assign(input, { animate });
    set('a\n');
    set('a\nb');
    expect(animate).toHaveBeenCalledTimes(2);
    const first = animate.mock.results.map((result) => result.value);
    expect(first.map((track) => track.startTime)).toEqual([125, 125]);

    // Interrupt the expansion while both elements are still moving.
    dock.getBoundingClientRect = () => new DOMRect(0, -20, 210, 52);
    input.getBoundingClientRect = () => new DOMRect(5, -12, 200, 42);
    set('a\nb\n');
    for (const track of first) expect(track.cancel).toHaveBeenCalledOnce();
    expect(animate).toHaveBeenNthCalledWith(3, { height: ['52px', '105px'] }, expect.anything());
    expect(animate).toHaveBeenNthCalledWith(
      4,
      {
        transform: ['translate3d(0,-44px,0)', 'translate3d(0,-103px,0)'],
      },
      expect.anything()
    );

    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    set('');
    expect(animate).toHaveBeenCalledTimes(4);
    expect(dock.style.getPropertyValue('--height')).toBe('32px');
  });
});
