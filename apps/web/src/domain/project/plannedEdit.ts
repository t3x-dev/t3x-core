/** Edit mode that begins on the next page of State: on a new branch, or with an older commit. */
export interface PlannedEdit {
  projectId: string;
  branch: string;
  /** The branch the new one is made from. Its page stays open until the new one exists. */
  from?: string;
  /** The commit whose content the draft starts with. */
  restore?: { commit: string; label: string };
}

let planned: PlannedEdit | undefined;

export const planEdit = (next: PlannedEdit | undefined) => {
  planned = next;
};

/** Only the way straight there counts. Any other page forgets it. */
export function plannedEdit(projectId: string, branch: string) {
  if (planned?.projectId === projectId && planned.branch === branch) return planned;
  if (planned?.projectId !== projectId || planned.from !== branch) planned = undefined;
  return undefined;
}
