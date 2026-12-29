import { toPlainLetters } from '@t3x-dev/core';

/** Application address policy. Never part of the Transition protocol. */
export const RESERVED_REPOSITORY_NAMES = ['new', 'settings'] as const;

export function inspectRepositoryName(input: string) {
  const wanted = toPlainLetters(input.trim());
  // A letter the address cannot hold becomes a dash, but never the first or last character.
  const name = /^[A-Za-z0-9._-]*$/.test(wanted)
    ? wanted
    : wanted.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  const code =
    input.trim().length === 0
      ? 'NAME_EMPTY'
      : name.length > 100
        ? 'NAME_TOO_LONG'
        : !/[A-Za-z0-9]/.test(name)
          ? 'NAME_REQUIRES_ALPHANUMERIC'
          : RESERVED_REPOSITORY_NAMES.some((word) => word === name.toLowerCase())
            ? 'NAME_RESERVED'
            : null;
  const messages = {
    NAME_EMPTY: 'Repository name is required.',
    NAME_TOO_LONG: 'Repository name must contain at most 100 characters.',
    NAME_REQUIRES_ALPHANUMERIC:
      'Use at least one letter from A to Z, or a number. The name is part of the web address.',
    NAME_RESERVED: 'This repository name is reserved for a system route.',
  };
  return {
    name,
    changed: name !== input,
    valid: code === null,
    code,
    message: code ? messages[code] : null,
  };
}
