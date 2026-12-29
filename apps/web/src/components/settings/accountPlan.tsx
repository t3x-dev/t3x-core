import type { ReactNode } from 'react';

export interface PlanLimit {
  used: number;
  limit: number;
}

export interface AccountPlan {
  /** What the person sees, such as "Pro". */
  name: string;
  /** A paid plan gets the amber ring and the lit picture. */
  paid: boolean;
  /** How much of the AI limit is used, from 0 to 1. Pages show it as a share, never a number. */
  ai: number;
  /** The same for one day, only for a plan that also has a limit for each day. */
  aiToday?: number;
  privateRepositories: PlanLimit;
  /** In bytes. */
  storage: PlanLimit;
  /** When the AI limit starts again, as an ISO time. */
  resets: string;
}

/*
 * The place for a plan. A server that people run themselves has none, so everything here is
 * empty. A hosted T3X replaces this one file, and Settings and the account menu show its plan.
 */

export function useAccountPlan(): AccountPlan | null {
  return null;
}

/** The button on the member card, such as one that starts a better plan. */
export function PlanAction(): ReactNode {
  return null;
}

/** The plan itself, above what the account uses. */
export function PlanCard(): ReactNode {
  return null;
}

/** What was paid, under what the account uses. */
export function PlanPayments(): ReactNode {
  return null;
}
