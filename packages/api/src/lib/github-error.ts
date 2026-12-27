/** A GitHub problem to tell the person about. Messages never include a key or a raw error. */
export class GitHubError extends Error {
  /** False when a write may have reached GitHub even though no answer came back. */
  readonly certain: boolean;
  readonly status?: number;
  constructor(message: string, options: { certain?: boolean; status?: number } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.certain = options.certain ?? true;
    this.status = options.status;
  }
}

export const KEY_REFUSED =
  'GitHub did not accept the key. It may be wrong or expired. Add a new one in Settings, under GitHub.';
