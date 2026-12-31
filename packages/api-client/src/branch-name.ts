/** What Git does not take in a branch name, and what could not be told apart in a link. */
const NOT_ALLOWED = /[\s~^:?*[\]\\#%"'<>|\p{Cc}]|\.\.|\/\/|@\{/u;

/**
 * Why a new branch cannot have this name, in words for a person, or undefined. The rules are
 * Git's, and two names never differ only in capital letters.
 */
export function branchNameProblem(name: string, existing: Iterable<string> = []) {
  if (!name) return 'Give the branch a name.';
  if (name.length > 200) return 'This branch name is too long.';
  if (
    NOT_ALLOWED.test(name) ||
    /^[-/.]|[/.]$|\/\.|\.lock(\/|$)/.test(name) ||
    name === '@' ||
    name.toUpperCase() === 'HEAD'
  )
    return 'Use letters, numbers, dots, slashes, underscores or hyphens in a branch name.';
  const same = name.toLowerCase();
  for (const other of existing)
    if (other.toLowerCase() === same) return `There is already a branch called “${other}”.`;
}
