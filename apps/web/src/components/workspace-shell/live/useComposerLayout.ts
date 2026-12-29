import { type RefObject, useCallback, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { useSourceThreadSessionRef } from '@/hooks/sourceThreads/sourceThreadSession';
import type { ChatSession } from '@/hooks/workspaces/useLiveWorkspaceChat';

type Motion = {
  box: Animation;
  input: Animation;
  duration: number;
  rate: number;
  slope: number;
};

function cancel(motion: Motion | undefined) {
  motion?.box.cancel();
  motion?.input.cancel();
}

function setPixels(element: HTMLElement, name: string, value: number) {
  const css = value + 'px';
  if (element.style.getPropertyValue(name) !== css) element.style.setProperty(name, css);
}

function positionEditor(
  dock: HTMLElement,
  input: HTMLTextAreaElement,
  from: DOMRect,
  height: number,
  origin: number,
  previous?: Motion
) {
  if (
    dock.style.getPropertyValue('--height') === height + 'px' &&
    dock.style.getPropertyValue('--origin') === origin + 'px'
  )
    return previous;

  const startY = input.getBoundingClientRect().top - from.bottom;
  const delta = height - from.height;
  const duration = Math.round(Math.min(270, 100 + 11.5 * Math.sqrt(Math.abs(delta))));
  // A cubic with x control points at 1/3 and 2/3 has linear time. Carry its
  // velocity into successive keystrokes, clamping to a monotone curve.
  let slope = 0.42;
  if (previous?.box.playState === 'running' && delta) {
    const t = Math.min(1, Number(previous.box.currentTime) / previous.duration);
    const velocity = previous.rate * (1 - t) * (6 * t + previous.slope * (1 - 3 * t));
    slope = Math.max(0, Math.min(2.7, (velocity * duration) / delta));
  }
  cancel(previous);
  setPixels(dock, '--height', height);
  setPixels(dock, '--origin', origin);
  dock.style.setProperty('--duration', duration + 'ms');
  if (
    !dock.dataset.composerLayout ||
    Math.abs(delta) < 0.25 ||
    !dock.animate ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  )
    return;

  const timing = { duration, easing: `cubic-bezier(.333333,${slope / 3},.666667,1)` };
  const move = (y: number) => `translate3d(0,${y}px,0)`;
  const box = dock.animate({ height: [from.height + 'px', height + 'px'] }, timing);
  const text = input.animate({ transform: [move(startY), move(origin)] }, timing);
  // Start both tracks on the current tick to avoid a repeated frame on key repeat.
  const now = document.timeline.currentTime;
  if (now !== null) box.startTime = text.startTime = now;
  return { box, input: text, slope, duration, rate: delta / duration };
}

export function useComposerLayout(
  inputRef: RefObject<HTMLTextAreaElement | null>,
  thread: ChatSession['thread'],
  value: string,
  composing: boolean
) {
  const dock = useRef<HTMLDivElement>(null);
  const extras = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLTextAreaElement>(null);
  const motion = useRef<Motion | undefined>(undefined);
  const expanded = useSourceThreadSessionRef(thread, 'shell.composerExpanded', false);

  const layout = useCallback(
    (followCaret: boolean) => {
      const input = inputRef.current;
      const bar = dock.current;
      const copy = probe.current;
      const pane = input?.form?.parentElement;
      if (!input || !bar || !copy || !pane || !slot.current || !extras.current) return;

      const visible = !!value.trim();
      if (!visible && !composing) expanded.current = false;
      const rect = bar.getBoundingClientRect();
      const free = slot.current.getBoundingClientRect();
      if (!rect.width || !free.width) return;

      const style = getComputedStyle(bar);
      const line = parseFloat(getComputedStyle(input).lineHeight);
      const tool = parseFloat(style.getPropertyValue('--tool'));
      const inset = parseFloat(style.getPropertyValue('--inset'));
      const room = pane.clientHeight - extras.current.offsetHeight;
      const limit = Math.min(10, Math.max(3, Math.floor((room * 0.44 - 28) / line)));

      // A separate textarea follows the same wrapping rules without disturbing
      // the live selection, native undo stack or IME candidate window.
      const measure = (width: number) => {
        if (copy.value !== value) copy.value = value;
        if (copy.style.width !== width + 'px') copy.style.width = width + 'px';
        return Math.max(1, Math.round(copy.scrollHeight / line));
      };
      if (visible && !expanded.current) {
        expanded.current = value.includes('\n') || measure(free.width) > 1;
      }
      // Text can fit on one line again after the tools move below it.
      const wide = expanded.current;
      const lines = wide ? measure(rect.width - inset * 2) : 1;
      const field = Math.min(lines, limit) * line;
      const height = tool + (wide ? field + 10 : 0);
      const origin = wide ? 2 - height : -(tool + line) / 2;
      motion.current = positionEditor(bar, input, rect, height, origin, motion.current);
      setPixels(bar, '--start', free.left - rect.left);
      setPixels(bar, '--end', rect.right - free.right);
      setPixels(bar, '--field', field);
      const shell = wide ? 'multi-line' : 'single-line';
      if (bar.dataset.composerLayout !== shell) bar.dataset.composerLayout = shell;
      input.toggleAttribute('data-scroll', lines > limit);

      if (composing) return;
      if (lines <= limit) {
        if (input.scrollTop) input.scrollTop = 0;
      } else if (followCaret && input.selectionStart === value.length) {
        input.scrollTop = input.scrollHeight;
      }
    },
    [inputRef, value, expanded, composing]
  );

  useLayoutEffect(() => layout(true), [layout]);
  const resize = useEffectEvent(() => layout(false));
  useLayoutEffect(() => {
    const pane = inputRef.current?.form?.parentElement;
    if (!pane || !slot.current || !extras.current) return;
    const observer = new ResizeObserver(resize);
    // These boxes change with the pane, tools or attachments, never with the
    // animated height itself. Hidden panes are remeasured when shown again.
    observer.observe(pane);
    observer.observe(slot.current);
    observer.observe(extras.current);
    document.fonts?.addEventListener('loadingdone', resize);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const stop = () => {
      cancel(motion.current);
      motion.current = undefined;
    };
    reduced?.addEventListener('change', stop);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', resize);
      reduced?.removeEventListener('change', stop);
      stop();
    };
  }, [inputRef]);
  return { dock, extras, slot, probe };
}
