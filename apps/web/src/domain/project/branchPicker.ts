import { getBranchNameError, normalizeBranchName } from './branchName';

export interface BranchChoice {
  kind: 'switch' | 'create';
  name: string;
}

export function branchChoices(
  branches: string[],
  current: string,
  query: string,
  canCreate: boolean
) {
  const term = query.trim();
  const name = normalizeBranchName(term);
  const exact = branches.includes(term) ? term : branches.includes(name) ? name : undefined;
  const invalid = canCreate && !exact ? getBranchNameError(name, branches) : null;
  const options: BranchChoice[] = [];
  if (exact) options.push({ kind: 'switch', name: exact });
  else if (canCreate && name && !invalid) options.push({ kind: 'create', name });

  // Partial matches remain selectable. An exact name always wins over a new branch.
  const search = term.toLowerCase();
  for (const branch of branches) {
    if (branch === exact || !branch.toLowerCase().includes(search)) continue;
    const choice: BranchChoice = { kind: 'switch', name: branch };
    if (branch === current && !term) options.unshift(choice);
    else options.push(choice);
  }
  return { options, invalid, initial: name && !invalid ? options[0] : undefined };
}
