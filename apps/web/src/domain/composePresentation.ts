const ACRONYMS = new Map([
  ['ai', 'AI'],
  ['api', 'API'],
  ['http', 'HTTP'],
  ['https', 'HTTPS'],
  ['id', 'ID'],
  ['mcp', 'MCP'],
  ['prd', 'PRD'],
  ['t3x', 'T3X'],
  ['url', 'URL'],
]);

export function humanizeComposeIdentifier(value: string) {
  const decoded = (() => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  })();
  return decoded
    .replace(/^\[key=|\]$/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word, index) => {
      const acronym = ACRONYMS.get(word.toLowerCase());
      if (acronym) return acronym;
      return index === 0 ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : word;
    })
    .join(' ');
}

export function isMachineCredential(actor: string) {
  return /^(agent|service):api-key:/.test(actor);
}

export function machineActorLabel(name: string, username?: string) {
  return username ? `${name} for @${username}` : name;
}

const IMPORTED = 'imported:';

/** Someone who acted in another T3X, before the project was imported. A name, not an account. */
export const isImportedActor = (actor: string) => actor.startsWith(IMPORTED);

export function composeActorLabel(actor: string) {
  // A credential ID is not a name. Its exact value stays in record details.
  if (isMachineCredential(actor)) return actor.startsWith('agent:') ? 'AI agent' : 'Service';
  if (isImportedActor(actor)) return `${actor.slice(IMPORTED.length)} (imported)`;
  const identity = actor.split(':').at(-1) ?? actor;
  return humanizeComposeIdentifier(identity);
}

/** Use the delegator kept with the action when the agent itself cannot be named. */
export function delegatedActorLabel(
  actor: { id: string; delegator?: { id: string } },
  label: (id: string) => string
) {
  const name = label(actor.id);
  if (!actor.delegator || name.includes(' for @')) return name;
  return `${name} for ${label(actor.delegator.id)}`;
}

export function composeNodeTitle(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const slots = (value as Record<string, unknown>).slots;
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) return undefined;
  const title = (slots as Record<string, unknown>).title;
  return typeof title === 'string' && title.trim() ? title : undefined;
}

export function composeValueLabel(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  if (value === null) return 'Empty';
  if (typeof value === 'string') {
    if (!value) return 'Empty text';
    return /^[A-Za-z0-9_-]+$/.test(value) && /[_-]/.test(value)
      ? humanizeComposeIdentifier(value)
      : value;
  }
  if (typeof value === 'number') return value.toLocaleString();
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    if (!value.length) return 'Empty list';
    const items = value.slice(0, 3).map((item) => composeValueLabel(item, 'Empty'));
    return `${items.join(', ')}${
      value.length > items.length ? ` +${value.length - items.length} more` : ''
    }`;
  }
  if (typeof value === 'object') {
    const title = composeNodeTitle(value);
    if (title) return title;
    const record = value as Record<string, unknown>;
    const preferred = ['title', 'name', 'label', 'key'].find(
      (key) => typeof record[key] === 'string' && String(record[key]).trim()
    );
    if (preferred) return humanizeComposeIdentifier(String(record[preferred]));
    const visible = Object.entries(record).filter(([key]) => key !== 'children');
    if (!visible.length && Array.isArray(record.children)) {
      return record.children.length ? `${record.children.length} child fields` : 'No child fields';
    }
    const count = Object.keys(record).length;
    return `${count} structured ${count === 1 ? 'field' : 'fields'}`;
  }
  return String(value);
}
