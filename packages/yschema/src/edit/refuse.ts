/** Why an action cannot be done, in words for a person or an AI. */
export class Refusal extends Error {
  constructor(
    reason: string,
    readonly code?: 'name_taken'
  ) {
    super(reason);
  }
}

export function refuse(reason: string, code?: 'name_taken'): never {
  throw new Refusal(reason, code);
}
