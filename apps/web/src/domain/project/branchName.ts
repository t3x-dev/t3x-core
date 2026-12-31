import { branchNameProblem } from '@t3x-dev/api-client';

export function normalizeBranchName(value: string): string {
  return value.trim().replace(/\s+/g, '-');
}

/** Nothing typed yet is no error. */
export function getBranchNameError(name: string, existingBranches: string[]): string | null {
  return name ? (branchNameProblem(name, existingBranches) ?? null) : null;
}
