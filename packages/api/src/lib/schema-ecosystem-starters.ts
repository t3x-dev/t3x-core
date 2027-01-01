import { builtInYSchemaModules, sha256CompositionValue } from '@t3x-dev/yschema';
import { extraSchemaEcosystemStarters } from './schema-ecosystem-extra-starters';
import { type Starter, starter } from './schema-ecosystem-starter';
import { featuredSchemaStarters } from './schema-featured-starters';

export const schemaEcosystemStarters: Starter[] = [
  starter(
    'product-brief',
    'Product brief',
    'Turn a problem into reviewable requirements.',
    ['planning', 'work', 'ecosystem:t3x', 'prd'],
    {
      product: {
        required: true,
        slots: {
          title: { type: 'string', minLength: 1 },
          problem: { type: 'string', minLength: 1 },
        },
        requiredSlots: ['title', 'problem'],
      },
      requirements: {
        required: true,
        repeated: true,
        slots: {
          title: { type: 'string', minLength: 1 },
          acceptance: { type: 'string', minLength: 1 },
          priority: { type: 'string', enum: ['must', 'should', 'could'] },
        },
        requiredSlots: ['title', 'acceptance'],
      },
    },
    {
      product: {
        title: 'Release checklist',
        problem: 'Release decisions need explicit acceptance criteria.',
      },
      requirements: {
        export: {
          title: 'Export a reviewed revision',
          acceptance: 'The exported file identifies the reviewed commit.',
          priority: 'must',
        },
      },
    },
    '# Product brief\n\nDescribe the problem and name each requirement. Review acceptance criteria before committing. This small PRD starter does not measure delivery success. T3X-authored; Apache-2.0.'
  ),
  starter(
    'care-checklist',
    'Care checklist',
    'A reusable checklist for everyday routines.',
    ['care', 'work', 'checklist', 'ecosystem:t3x'],
    {
      checklist: {
        required: true,
        slots: { title: { type: 'string', minLength: 1 } },
        requiredSlots: ['title'],
      },
      items: {
        required: true,
        repeated: true,
        slots: {
          task: { type: 'string', minLength: 1 },
          done: { type: 'boolean' },
          note: { type: 'string' },
        },
        requiredSlots: ['task', 'done'],
      },
    },
    {
      checklist: { title: 'Daily dog care' },
      items: {
        water: { task: 'Refresh the water bowl', done: false },
        walk: { task: 'Record today’s walk', done: false, note: '' },
      },
    },
    '# Care checklist\n\nRename the routine and add named items. Check off completed work and leave an optional note. Use it for household routines, equipment checks or team handoffs. It is a tracking template, not health advice. T3X-authored; Apache-2.0.'
  ),
  starter(
    'compose-services',
    'Compose services',
    'Review image-based service configuration before delivery.',
    ['infrastructure', 'devops', 'ecosystem:docker-compose', 'configuration'],
    {
      services: {
        required: true,
        repeated: true,
        slots: {
          image: { type: 'string', minLength: 1 },
          ports: { type: 'array' },
          environment: { type: 'object' },
          restart: { type: 'string', enum: ['no', 'always', 'on-failure', 'unless-stopped'] },
        },
        requiredSlots: ['image'],
      },
    },
    {
      services: {
        web: {
          image: 'nginx:1.28-alpine',
          ports: ['127.0.0.1:8080:80'],
          restart: 'unless-stopped',
        },
      },
    },
    '# Compose services\n\nAn image-based subset of Docker Compose: named services, image, ports, environment mapping and restart policy. Export the configuration and run `docker compose config --quiet` with your installed Compose version before deployment.\n\nT3X checks the declared fields; it does not validate port syntax, image availability, interpolation or runtime behavior. Build-only services and the complete Compose specification are outside this starter.\n\nReferences: https://docs.docker.com/reference/compose-file/services/\n\nT3X-authored; Apache-2.0. Docker does not publish or endorse this starter.'
  ),
  starter(
    'decision-record',
    'Decision record',
    'Capture a decision with context and reviewable consequences.',
    ['planning', 'work', 'ecosystem:t3x', 'decision'],
    {
      decision: {
        required: true,
        slots: {
          title: { type: 'string', minLength: 1 },
          context: { type: 'string', minLength: 1 },
          choice: { type: 'string', minLength: 1 },
          status: { type: 'string', enum: ['proposed', 'accepted', 'superseded'] },
        },
        requiredSlots: ['title', 'context', 'choice'],
      },
      consequences: {
        required: true,
        repeated: true,
        slots: {
          title: { type: 'string', minLength: 1 },
          effect: { type: 'string', minLength: 1 },
        },
        requiredSlots: ['title', 'effect'],
      },
    },
    {
      decision: {
        title: 'Pin exact schema versions in Studio',
        context: 'Catalog browsing can suggest a family, but apply must stay exact.',
        choice: 'Add a candidate at a named version and hash before Workspace apply.',
        status: 'accepted',
      },
      consequences: {
        replay: {
          title: 'Replay stays deterministic',
          effect: 'Studio apply uses the reviewed hash, not the latest catalog name.',
        },
      },
    },
    '# Decision record\n\nName the decision, write the context, and record the choice. Attach named consequences so later reviews can see what was accepted. T3X checks the declared fields; it does not prove the decision was implemented or remains current. T3X-authored; Apache-2.0.'
  ),
  ...extraSchemaEcosystemStarters,
  ...featuredSchemaStarters,
];

/** Earlier starters and building blocks. Discover does not list them; projects and the Schema library still use them. */
export const libraryOnlyNames = [
  ...schemaEcosystemStarters.filter((item) => !featuredSchemaStarters.includes(item)),
  ...builtInYSchemaModules,
].map((item) => item.canonicalName);

/** Starters that are no longer shipped. Databases seeded earlier still hold them: no list shows them, and projects that use one can still read it by name. */
export const retiredStarterNames = ['t3x/evaluation-cases'];

/** The shipped original of a release, with its sections in the written order. The database keeps no order. */
export async function shippedStarter(
  canonicalName: string,
  version: string,
  hash: string
): Promise<Starter | undefined> {
  const shipped = schemaEcosystemStarters.find(
    (item) => item.canonicalName === canonicalName && item.version === version
  );
  return shipped && (await sha256CompositionValue(shipped)) === hash ? shipped : undefined;
}
