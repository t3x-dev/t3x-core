import type { ReactNode } from 'react';
import type { PlanLimit } from '@/domain/usage';

export interface AccountPlan {
  /** What the person sees, such as "Pro". */
  name: string;
  /** A paid plan gets the amber ring and the lit picture. */
  paid: boolean;
}

export interface PlanUse {
  /** Left out while the plan has no AI. */
  ai?: {
    /** How much of the limit is used, from 0 to 1. Pages show a bar, never a number. */
    month: number;
    /** The same for one day, only for a plan that also has a limit for each day. */
    today?: number;
    /** When the month starts again, as an ISO time. */
    resets: string;
  };
  privateRepositories: PlanLimit;
  /** Different people with access to private repositories. */
  people?: PlanLimit;
  /** In bytes. */
  storage: PlanLimit;
}

/*
 * The place for a plan. A server that people run themselves has none, so everything here is
 * empty. A hosted T3X replaces this one file, and Settings and the account menu show its plan.
 * `null` means that there are no plans, and `undefined` that the plan is not known yet.
 */

export function useAccountPlan(): AccountPlan | null | undefined {
  return null;
}

/** What is used of the plan. */
export function usePlanUse(): PlanUse | null | undefined {
  return null;
}

/** The button on the member card, such as one that starts a better plan. */
export function PlanAction(): ReactNode {
  return null;
}

/** The button beside something that needs a better plan. `null` when nothing better can be bought. */
export function useUpgradeAction(): ReactNode {
  return null;
}

/** The plan itself, above what the account uses. It also says when the plan cannot be read. */
export function PlanCard(): ReactNode {
  return null;
}

/** The last part of the profile page, where a hosted account can be deleted. */
export function DeleteAccount(): ReactNode {
  return null;
}

/** What else belongs to the plan, such as payments, under what the account uses. */
export function PlanPayments(): ReactNode {
  return null;
}
