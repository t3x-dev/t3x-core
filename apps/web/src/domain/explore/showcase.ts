import type { ExploreTopic, ShowcaseItem } from '@t3x-dev/api-client';

/** One color pair for each T3X template. Other projects take the one of their topic. */
export type Look = 'trip' | 'product' | 'week' | 'skill' | 'cluster' | 'compose';
const LOOKS: Record<string, Look> = {
  't3x/trip-plan': 'trip',
  't3x/product-plan': 'product',
  't3x/weekly-meeting': 'week',
  't3x/agent-skill': 'skill',
  't3x/kubernetes-app': 'cluster',
  't3x/docker-compose': 'compose',
};
const TOPIC_LOOKS: Record<ExploreTopic, Look> = {
  life: 'trip',
  work: 'product',
  ai: 'skill',
  infrastructure: 'compose',
};
export const lookOf = (item: Pick<ShowcaseItem, 'id' | 'topic'>): Look =>
  LOOKS[item.id] ?? (item.topic ? TOPIC_LOOKS[item.topic] : 'week');

/** What someone could type to start with this template. */
const IDEAS: Record<Look, string> = {
  trip: 'A long weekend in Kyoto',
  product: 'An app for shared shopping',
  week: 'Meeting notes people read',
  skill: 'An agent that writes release notes',
  cluster: 'A web service that stays up',
  compose: 'A blog with its own database',
};
export const ideaOf = (item: ShowcaseItem) => IDEAS[lookOf(item)];

/** Read one value of an example. A missing step gives undefined. */
export const at = (value: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (part, key) =>
      part && typeof part === 'object'
        ? (part as Record<string | number, unknown>)[key]
        : undefined,
    value
  );
export const words = (value: unknown): string =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string').join(', ')
    : typeof value === 'string' || typeof value === 'number'
      ? String(value)
      : '';

/** `2027-04-10` as `10 April`. Anything else stays as it is. */
export function dayAndMonth(value: unknown): string {
  const text = words(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  return new Date(`${text}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

/** A part of a project by its name alone. How it is stored does not matter here. */
export function plainName(name: string): string {
  const text = name.replace(/\.(ya?ml|json)$/, '').replace(/[-_]+/g, ' ');
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

export interface Peek {
  label: string;
  title: string;
  note: string;
  /** Shares of a whole, from 0 to 1. */
  shares?: number[];
}

const PEEKS: Record<Look, (example: unknown) => Peek[]> = {
  trip: (x) => {
    const limit = Number(at(x, 'budget.yaml', 'limit'));
    const day = (name: string): Peek => ({
      label: plainName(name),
      title: words(at(x, 'days', name, 'title')),
      note: words((at(x, 'days', name, 'plan') as string[] | undefined)?.slice(0, 2)),
    });
    return [
      {
        label: 'Budget',
        title: `${limit.toLocaleString('en')} ${words(at(x, 'budget.yaml', 'currency'))}`,
        note: 'Flights, hotel, food',
        shares: ['flights', 'hotel', 'food'].map(
          (name) => Number(at(x, 'budget.yaml', name)) / limit
        ),
      },
      day('day-2.yaml'),
      day('day-3.yaml'),
      {
        label: 'Booking',
        title: words(at(x, 'bookings.yaml', 'tea', 'what')),
        note: at(x, 'bookings.yaml', 'tea', 'status') === 'booked' ? 'Booked' : 'Still to book',
      },
      {
        label: 'Open question',
        title: words(at(x, 'open-questions.yaml', 'luggage', 'question')),
        note: `${words(at(x, 'open-questions.yaml', 'luggage', 'who_decides'))} decides`,
      },
    ];
  },
  product: (x) => [
    {
      label: 'Goal',
      title: `From ${words(at(x, 'goals.yaml', 'duplicates', 'today'))} to ${words(at(x, 'goals.yaml', 'duplicates', 'target'))}`,
      note: `By ${dayAndMonth(at(x, 'goals.yaml', 'duplicates', 'by'))}`,
    },
    {
      label: 'Requirement',
      title: words(at(x, 'requirements', 'share.yaml', 'title')),
      note: words(at(x, 'requirements', 'share.yaml', 'done_when', 0)),
    },
    {
      label: 'Promise',
      title: words(at(x, 'product.yaml', 'promise')),
      note: words(at(x, 'product.yaml', 'name')),
    },
    {
      label: 'Risk',
      title: words(at(x, 'risks.yaml', 'connection', 'risk')),
      note: words(at(x, 'risks.yaml', 'connection', 'plan')),
    },
    {
      label: 'Launch',
      title: dayAndMonth(at(x, 'launch.yaml', 'date')),
      note: `Stop if: ${words(at(x, 'launch.yaml', 'stop_if'))}`,
    },
  ],
  week: (x) => {
    const second = at(x, 'weeks', '2027-w02.yaml');
    return [
      {
        label: 'Every week',
        title: words(at(x, 'meeting.yaml', 'when')),
        note: words(at(x, 'meeting.yaml', 'people')),
      },
      {
        label: 'Week 1',
        title: words(at(x, 'weeks', '2027-w01.yaml', 'decisions', 0)),
        note: words(at(x, 'weeks', '2027-w01.yaml', 'decisions', 1)),
      },
      { label: 'Week 2', title: words(at(second, 'decisions', 0)), note: 'Decided together' },
      {
        label: 'Action',
        title: words(at(second, 'actions', 0, 'task')),
        note: `${words(at(second, 'actions', 0, 'owner'))}, by ${dayAndMonth(at(second, 'actions', 0, 'due'))}`,
      },
      { label: 'Still open', title: words(at(second, 'open', 0)), note: 'For next week' },
    ];
  },
  skill: (x) => [
    { label: 'Starts with', title: words(at(x, 'use-when.yaml', 'yes', 0)), note: 'Its one job' },
    {
      label: 'Never',
      title: words(at(x, 'rules.yaml', 'never', 0)),
      note: words(at(x, 'rules.yaml', 'always', 0)),
    },
    {
      label: 'Last step',
      title: words(at(x, 'steps.yaml', '4-publish', 'do')),
      note: 'It asks a person first',
    },
    {
      label: 'Test',
      title: 'Nothing was merged',
      note: words(at(x, 'checks', 'empty.yaml', 'expect', 0)),
    },
    {
      label: 'Test',
      title: 'The old login is gone',
      note: words(at(x, 'checks', 'breaking.yaml', 'expect', 0)),
    },
  ],
  cluster: (x) => {
    const spec = at(x, 'app', 'deployment.yaml', 'spec');
    const memory = (part: string) =>
      words(at(spec, 'template', 'spec', 'containers', 0, 'resources', part, 'memory'));
    return [
      {
        label: 'Copies',
        title: `${words(at(spec, 'replicas'))} at once`,
        note: 'If one stops, the other answers',
      },
      {
        label: 'Memory',
        title: memory('requests'),
        note: `Never more than ${memory('limits')}`,
      },
      { label: 'Safety', title: 'Never runs as root', note: 'Set from the first day' },
      {
        label: 'Front door',
        title: `Port ${words(at(x, 'app', 'service.yaml', 'spec', 'ports', 0, 'port'))}`,
        note: 'One address for every copy',
      },
      { label: 'Update', title: 'One new copy first', note: 'Then an old one goes' },
    ];
  },
  compose: (x) => {
    const services = at(x, 'compose.yaml', 'services');
    return [
      {
        label: 'Website',
        title: words(at(services, 'web', 'image')),
        note: 'On your computer only',
      },
      {
        label: 'Database',
        title: words(at(services, 'db', 'image')),
        note: `Asked every ${words(at(services, 'db', 'healthcheck', 'interval'))} if it is well`,
      },
      {
        label: 'Order',
        title: 'The website waits for its database',
        note: 'Nothing starts too early',
      },
      {
        label: 'Kept',
        title: Object.keys((at(x, 'compose.yaml', 'volumes') as object | undefined) ?? {})
          .map((name, index) => (index ? name : plainName(name)))
          .join(' and '),
        note: 'Still there after a restart',
      },
      {
        label: 'On the server',
        title: words(at(x, 'compose.prod.yaml', 'services', 'web', 'environment', 'url')).replace(
          /^https?:\/\//,
          ''
        ),
        note: 'Only what differs there',
      },
    ];
  },
};

/** Five real values out of a template, for the cards at the top. */
export const peeks = (item: ShowcaseItem): Peek[] =>
  item.example ? PEEKS[lookOf(item)](item.example).filter(({ title }) => title) : [];

/** Long words and sentences take smaller letters, so that a card always holds them. */
export function titleSize(title: string): 'large' | 'medium' | 'small' {
  const longest = Math.max(...title.split(/\s+/).map((word) => word.length));
  if (longest > 13 || title.length > 34) return 'small';
  return longest > 10 || title.length > 22 ? 'medium' : 'large';
}

export const sumOf = (days: number[]) => days.reduce((all, day) => all + day, 0);
export const thisWeek = (item: ShowcaseItem) => sumOf(item.uses.week) + sumOf(item.likes.week);
export const weekOf = (item: ShowcaseItem) =>
  item.uses.week.map((count, day) => count + (item.likes.week[day] ?? 0));

export const MEASURES = [
  ['rules', 'Rules checked'],
  ['values', 'Values inside'],
  ['parts', 'Parts to open'],
  ['versions', 'Versions kept'],
] as const;
export type Measure = (typeof MEASURES)[number][0];

export type Strongest = Record<Measure, number>;
export const strongest = (items: ShowcaseItem[]): Strongest =>
  Object.fromEntries(
    MEASURES.map(([key]) => [key, Math.max(1, ...items.map((item) => item[key]))])
  ) as Strongest;
const strength = (item: ShowcaseItem, most: Strongest) =>
  MEASURES.reduce((all, [key]) => all + item[key] / most[key], 0);

/** The one thing that this item has more of than anything else on the list. */
export function winOf(item: ShowcaseItem, items: ShowcaseItem[]): string | null {
  const ways: [string, (one: ShowcaseItem) => number][] = [
    ['Most used', (one) => one.uses.total],
    ['Most liked', (one) => one.likes.total],
    ['Most rules', (one) => one.rules],
    ['Most values', (one) => one.values],
    ['Most parts', (one) => one.parts],
    ['Most versions', (one) => one.versions],
  ];
  const won = ways.find(
    ([, value]) =>
      value(item) > 0 && items.every((one) => one.id === item.id || value(one) < value(item))
  );
  return items.length > 1 && won ? won[0] : null;
}

export type Order = 'week' | 'strong' | 'all' | 'new';
export const ORDERS: [Order, string, string][] = [
  ['week', 'This week', 'New uses and likes in the last seven days.'],
  ['strong', 'Strongest', 'The most rules, values, parts and versions inside.'],
  ['all', 'Most used', 'Projects that people started from it.'],
  ['new', 'New', 'Shared most recently.'],
];
export const TOPICS: [ExploreTopic | 'all', string][] = [
  ['all', 'All'],
  ['life', 'Life'],
  ['work', 'Work'],
  ['ai', 'AI'],
  ['infrastructure', 'Infrastructure'],
];

export function ranked(items: ShowcaseItem[], order: Order, topic: ExploreTopic | 'all') {
  const shown = items.filter((item) => topic === 'all' || item.topic === topic);
  const most = strongest(items);
  const value: Record<Order, (item: ShowcaseItem) => number> = {
    week: thisWeek,
    strong: (item) => strength(item, most),
    all: (item) => item.uses.total,
    new: (item) => Date.parse(item.createdAt),
  };
  return shown.sort(
    (a, b) => value[order](b) - value[order](a) || strength(b, most) - strength(a, most)
  );
}

/** A new T3X has no activity yet. Then what is inside says more than a list of zeros. */
export const firstOrder = (items: ShowcaseItem[]): Order =>
  items.some((item) => thisWeek(item) > 0) ? 'week' : 'strong';

function everyText(value: unknown): string {
  if (Array.isArray(value)) return value.map(everyText).join(' ');
  if (value && typeof value === 'object')
    return Object.entries(value)
      .map(([name, part]) => `${plainName(name)} ${everyText(part)}`)
      .join(' ');
  return words(value);
}
/** Everything that has all the words, also deep inside an example. A title counts most. */
export function matching(items: ShowcaseItem[], text: string): ShowcaseItem[] {
  const asked = text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!asked.length) return [];
  return items
    .map((item) => {
      const title = item.title.toLocaleLowerCase();
      const all = [title, item.description, item.topic, ...item.strengths, everyText(item.example)]
        .join(' ')
        .toLocaleLowerCase();
      const found = asked.every((word) => all.includes(word));
      return { item, score: found ? 1 + asked.filter((word) => title.includes(word)).length : 0 };
    })
    .filter(({ score }) => score)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}
