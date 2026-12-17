import { useLayoutEffect, useRef } from 'react';
import { useReadingPosition } from '../useReadingPosition';

// Move only this card's viewport after its own action. A short pane can
// otherwise hide the result above or below the part the user is reading.
export function useLocalChangeFeedback() {
  const reading = useReadingPosition();
  const feedback = useRef<HTMLOutputElement>(null);
  const requested = useRef(false);
  useLayoutEffect(() => {
    if (!requested.current) return;
    requested.current = false;
    const pane = reading.current;
    const message = feedback.current;
    if (!pane || !message) return;
    const bounds = message.getBoundingClientRect();
    const top = bounds.top - pane.getBoundingClientRect().top + pane.scrollTop;
    pane.scrollTop = top + bounds.height <= pane.clientHeight ? 0 : Math.max(0, top - 8);
    message.focus({ preventScroll: true });
  });
  return {
    reading,
    feedback,
    run(action: () => void) {
      requested.current = true;
      action();
    },
  };
}
