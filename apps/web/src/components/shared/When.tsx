import { historyTime, itemTime } from '@/domain/format/formatters';

/** The one way to show when something happened. The exact time is the tooltip. */
export function When({ at }: { at?: string | null }) {
  if (!at || !Number.isFinite(Date.parse(at))) return <>Time unknown</>;
  return (
    <time dateTime={at} title={historyTime(at)}>
      {itemTime(at)}
    </time>
  );
}
