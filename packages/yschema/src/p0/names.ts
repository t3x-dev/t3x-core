const NAME = '[A-Za-z][A-Za-z0-9_-]*';

/** Names of nodes, slots and repeated items. Case matters, and `/` stays the path separator. */
export const SCHEMA_KEY_PATTERN = `^${NAME}$`;

const KEY_RE = new RegExp(SCHEMA_KEY_PATTERN);

export const SCHEMA_PATH_RE = new RegExp(`^${NAME}(/${NAME})*$`);

/** Relation types are shared identifiers, not names taken from a user's file. */
export const RELATION_TYPE_RE = /^[a-z][a-z0-9_]*$/;

export function isSchemaKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_RE.test(value);
}
