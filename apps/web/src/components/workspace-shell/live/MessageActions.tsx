import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useClipboard } from '@/hooks/shared/useClipboard';
import styles from './MessageActions.module.css';

/** What you can do with one message. It waits until you point at the message or reach it by key. */
export function MessageActions({
  text,
  own,
  last,
}: {
  text: string;
  own?: boolean;
  last?: boolean;
}) {
  const { copy } = useClipboard();
  const [result, setResult] = useState<'Copied' | 'Could not copy'>();
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [result]);
  const label = own ? 'Copy your message' : 'Copy reply';
  return (
    <div className={styles.actions} data-own={own} data-shown={last || !!result || undefined}>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={async () => setResult((await copy(text)) ? 'Copied' : 'Could not copy')}
      >
        {result === 'Copied' ? <Check size={15} /> : <Copy size={15} />}
      </button>
      <output>{result}</output>
    </div>
  );
}
