/** A plain name, or a file name such as `compose.yaml`. Other dots stay out. */
const NAME = '[A-Za-z][A-Za-z0-9_-]*(?:(?:\\.[A-Za-z0-9_-]+)*\\.(?:ya?ml|json))?';
const ITEM = '[A-Za-z0-9][A-Za-z0-9_.-]*';

/** Names a schema declares for nodes and slots. Case matters, and `/` stays the path separator. */
export const SCHEMA_KEY_PATTERN = `^${NAME}$`;

/** Names a document gives to repeated items. These may also use dots and start with a number. */
export const ITEM_KEY_PATTERN = `^${ITEM}$`;

const SCHEMA_KEY_RE = new RegExp(SCHEMA_KEY_PATTERN);
const ITEM_KEY_RE = new RegExp(ITEM_KEY_PATTERN);

/** A path through schema definitions, and a path through a document's content. */
export const SCHEMA_PATH_RE = new RegExp(`^${NAME}(/${NAME})*$`);
export const CONTENT_PATH_RE = new RegExp(`^${ITEM}(/${ITEM})*$`);

/** Relation types are shared identifiers, not names taken from a user's file. */
export const RELATION_TYPE_RE = /^[a-z][a-z0-9_]*$/;

export function isSchemaKey(value: unknown): value is string {
  return typeof value === 'string' && SCHEMA_KEY_RE.test(value);
}

export function isItemKey(value: unknown): value is string {
  return typeof value === 'string' && ITEM_KEY_RE.test(value);
}
