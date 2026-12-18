export function normalizeBranchName(value: string): string {
  return value.trim().replace(/\s+/g, '-');
}

export function getBranchNameError(name: string, existingBranches: string[]): string | null {
  if (!name) return null;
  if (
    name === '.' ||
    name === '..' ||
    !/^[\w./-]+$/.test(name) ||
    name.startsWith('/') ||
    name.endsWith('/')
  ) {
    return 'Enter a valid branch name without leading or trailing slashes.';
  }
  if (existingBranches.includes(name)) return `Branch “${name}” already exists.`;
  return null;
}
