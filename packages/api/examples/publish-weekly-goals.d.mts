type Receipt = Record<string, unknown>;

export type WeeklyGoalsExampleOptions = {
  api: string;
  namespace: string;
  token: string;
} & (
  | { receipt: string; readReceipt?: never; writeReceipt?: never }
  | {
      receipt?: never;
      readReceipt: () => Receipt | null | Promise<Receipt | null>;
      writeReceipt: (state: Receipt) => void | Promise<void>;
    }
);

export function publishWeeklyGoals(
  options: WeeklyGoalsExampleOptions,
  pack: Record<string, unknown>
): Promise<{ project: string; schema: string; content: string }>;
