// Next mounts the page again when its query changes, so a press on Edit schema is
// remembered here until the editor opens. Opening an address never sets it.
let pressedFor: string | undefined;

export function rememberDraftStart(projectId: string) {
  pressedFor = projectId;
}

export function forgetDraftStart() {
  pressedFor = undefined;
}

/** Whether Edit schema was pressed for this repository. Answers once. */
export function takeDraftStart(projectId: string) {
  const pressed = pressedFor === projectId;
  if (pressed) pressedFor = undefined;
  return pressed;
}
