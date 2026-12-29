const SIZES = ['bytes', 'KB', 'MB', 'GB', 'TB'];

/** A size the way plans state it: 1 MB is a million bytes. */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 999.5 && unit < SIZES.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit === 0 || value >= 99.5 ? Math.round(value) : Number(value.toFixed(1))} ${SIZES[unit]}`;
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const formatCount = (count: number) => compact.format(count);

/** "3 repositories", or "1 repository". */
export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** What is used of a limit. A plan can also leave something without one. */
export interface PlanLimit {
  used: number;
  limit: number | null;
}

/** How full a limit is, from 0 to 1 and more. */
export const share = ({ used, limit }: PlanLimit) =>
  limit === null ? undefined : limit > 0 ? used / limit : 1;

/** "3 of 5", or only "3" without a limit. */
export const ofLimit = ({ used, limit }: PlanLimit, show: (value: number) => string) =>
  limit === null ? show(used) : `${show(used)} of ${show(limit)}`;

/** "34%", rounded down, so 100% means all of it. A little is never nothing. */
export const formatShare = (part: number) =>
  part > 0 && part < 0.01 ? '<1%' : `${Math.floor(part * 100)}%`;

/** One total for each of the last UTC days, oldest first. Days with no use are 0. */
export function tokensPerDay(
  summary: readonly { period: string; input_tokens: number; output_tokens: number }[],
  days: number,
  now = Date.now()
): number[] {
  const totals = new Map(
    summary.map((row) => [row.period.slice(0, 10), row.input_tokens + row.output_tokens])
  );
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(now - (days - 1 - index) * 86_400_000).toISOString().slice(0, 10);
    return totals.get(day) ?? 0;
  });
}
