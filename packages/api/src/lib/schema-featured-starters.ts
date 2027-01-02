import type { NodeSchema, SlotSchema, YSchemaModuleArtifactV2 } from '@t3x-dev/yschema';

/** The templates that Discover shows first. Each one starts as a finished, believable example. */
type Starter = YSchemaModuleArtifactV2 & {
  license: 'Apache-2.0';
  readme: string;
  starter: Record<string, unknown>;
};

const text = (description?: string, more: SlotSchema = {}): SlotSchema => ({
  type: 'string',
  minLength: 1,
  ...(description ? { description } : {}),
  ...more,
});
const oneOf = (values: string[], description?: string): SlotSchema => ({
  type: 'string',
  enum: values,
  ...(description ? { description } : {}),
});
const date = (description?: string): SlotSchema => ({
  type: 'string',
  format: 'date',
  ...(description ? { description } : {}),
});
const amount = (description?: string): SlotSchema => ({
  type: 'number',
  minimum: 0,
  ...(description ? { description } : {}),
});
const flag: SlotSchema = { type: 'boolean' };
const texts = (description?: string): SlotSchema => ({
  type: 'array',
  items: text(),
  ...(description ? { description } : {}),
});
/** A list whose items are recognised by one property, so a change names the item it belongs to. */
const list = (
  itemKey: string,
  properties: Record<string, SlotSchema>,
  requiredProperties: string[] = [itemKey],
  description?: string
): SlotSchema => ({
  type: 'array',
  itemKey,
  items: { type: 'object', properties, requiredProperties },
  ...(description ? { description } : {}),
});
const object = (
  properties: Record<string, SlotSchema>,
  requiredProperties: string[] = []
): SlotSchema => ({ type: 'object', properties, requiredProperties });

function starter(
  slug: string,
  title: string,
  description: string,
  tags: string[],
  nodes: Record<string, NodeSchema>,
  sample: Record<string, unknown>,
  readme: string,
  version = '1.0.0'
): Starter {
  return {
    apiVersion: 't3x.dev/yschema-module/v2',
    canonicalName: `t3x/${slug}`,
    version,
    title,
    description,
    status: 'published',
    source: 'official',
    license: 'Apache-2.0',
    tags,
    compatibility: { yschema: ['0.1'] },
    provides: [{ capability: `t3x.starter.${slug}`, version: 1 }],
    imports: [],
    contribution: { nodes },
    starter: sample,
    readme: `# ${title}\n\n${readme}\n\nT3X-authored; Apache-2.0.`,
  };
}

const composeService: Record<string, SlotSchema> = {
  image: text('Name with an exact version tag'),
  command: { description: 'Text, or a list of words' },
  restart: text(undefined, {
    pattern: '^(no|always|unless-stopped|on-failure(:[0-9]+)?)$',
  }),
  ports: texts('Quoted, as "address:host:container"'),
  environment: { type: 'object' },
  volumes: texts('As name:path or ./folder:path'),
  depends_on: { type: 'object' },
  healthcheck: object({
    test: { type: 'array' },
    interval: text(),
    timeout: text(),
    retries: { type: 'integer', minimum: 1 },
    start_period: text(),
  }),
};

const kubernetesMetadata: Record<string, SlotSchema> = {
  name: text(undefined, { pattern: '^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$', maxLength: 253 }),
  namespace: text(undefined, { pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$' }),
  labels: { type: 'object' },
};

export const featuredSchemaStarters: Starter[] = [
  starter(
    'trip-plan',
    'Trip plan',
    'Days, bookings and budget for one trip, agreed by everyone going.',
    ['planning', 'travel', 'ecosystem:t3x'],
    {
      'trip.yaml': {
        required: true,
        slots: {
          destination: text('Where the trip goes'),
          start: date('First day'),
          end: date('Last day'),
          travellers: texts('Everyone who is going'),
          goal: text('What would make this a good trip'),
        },
        requiredSlots: ['destination', 'start', 'end', 'travellers'],
      },
      'budget.yaml': {
        required: true,
        slots: {
          currency: { type: 'string', format: 'currency' },
          limit: amount('The most the group wants to spend in total'),
          flights: amount(),
          hotel: amount(),
          food: amount(),
          activities: amount(),
          transport: amount(),
        },
        requiredSlots: ['currency', 'limit'],
      },
      'bookings.yaml': {
        repeated: true,
        description: 'Everything that needs a reservation',
        slots: {
          what: text(),
          date: date(),
          cost: amount(),
          status: oneOf(['to_book', 'booked', 'cancelled']),
          reference: text('Booking code from the confirmation'),
          free_cancellation_until: date(),
        },
        requiredSlots: ['what', 'status'],
      },
      days: {
        required: true,
        repeated: true,
        description: 'One file for each day, named day-1.yaml, day-2.yaml and so on',
        slots: {
          date: date(),
          title: text('The day in a few words'),
          plan: texts('What happens, in order'),
          rain_plan: text('What to do instead when it rains'),
        },
        requiredSlots: ['date', 'title', 'plan'],
      },
      'open-questions.yaml': {
        repeated: true,
        description: 'What the group still has to decide',
        slots: { question: text(), who_decides: text(), by: date() },
        requiredSlots: ['question'],
      },
    },
    {
      'trip.yaml': {
        destination: 'Kyoto, Japan',
        start: '2027-04-10',
        end: '2027-04-13',
        travellers: ['Mia', 'Tom'],
        goal: 'See the late cherry blossom without rushing.',
      },
      'budget.yaml': {
        currency: 'AUD',
        limit: 4200,
        flights: 1900,
        hotel: 960,
        food: 560,
        activities: 240,
        transport: 180,
      },
      'bookings.yaml': {
        flights: {
          what: 'Return flights to Osaka Kansai',
          date: '2027-04-10',
          cost: 1900,
          status: 'to_book',
        },
        hotel: {
          what: 'Three nights near Gion',
          date: '2027-04-10',
          cost: 960,
          status: 'to_book',
        },
        tea: {
          what: 'Tea ceremony for two',
          date: '2027-04-12',
          cost: 120,
          status: 'to_book',
        },
      },
      days: {
        'day-1.yaml': {
          date: '2027-04-10',
          title: 'Arrive and slow down',
          plan: ['Train from the airport', 'Check in', 'Dinner at Nishiki Market'],
        },
        'day-2.yaml': {
          date: '2027-04-11',
          title: 'Temples in the east',
          plan: ['Kiyomizu-dera early', 'Walk down to Gion', 'Dinner in Pontocho'],
          rain_plan: 'Kyoto National Museum in the morning',
        },
        'day-3.yaml': {
          date: '2027-04-12',
          title: 'Arashiyama and tea',
          plan: ['Bamboo grove before 8', 'Lunch by the river', 'Tea ceremony at 15:00'],
          rain_plan: 'Railway Museum before the tea ceremony',
        },
        'day-4.yaml': {
          date: '2027-04-13',
          title: 'Last walk and home',
          plan: ['Philosopher’s Path', 'Pack', 'Evening flight'],
        },
      },
      'open-questions.yaml': {
        luggage: {
          question: 'Send the luggage ahead or carry it on the train?',
          who_decides: 'Tom',
          by: '2027-03-20',
        },
      },
    },
    'Plan one trip together. Change the destination, dates and people, then replace the days one by one.\n\n- **Budget** keeps the limit beside what each part costs.\n- **Bookings** show what still needs a reservation.\n- **Days** can hold a plan for rain.\n- **Open questions** keep undecided things out of the plan.\n\nPrices and times are examples. T3X checks that the fields are filled in; it does not check prices, opening hours or availability, and it does not add up the budget.',
    '1.1.0'
  ),
  starter(
    'product-plan',
    'Product plan',
    'The problem, the goals and what you will build, with a test for each requirement.',
    ['planning', 'work', 'product', 'prd', 'ecosystem:t3x'],
    {
      'product.yaml': {
        required: true,
        slots: {
          name: text(),
          problem: text('The problem in the words of the people who have it'),
          audience: text('Who has this problem'),
          promise: text('What gets better for them, in one sentence'),
          owner: text('Who decides'),
          status: oneOf(['draft', 'agreed', 'building', 'launched']),
        },
        requiredSlots: ['name', 'problem', 'audience', 'promise', 'status'],
      },
      'goals.yaml': {
        required: true,
        repeated: true,
        slots: {
          measure: text('What you will count'),
          today: text('Where it stands now'),
          target: text('Where it should be'),
          by: date(),
        },
        requiredSlots: ['measure', 'target'],
      },
      requirements: {
        required: true,
        repeated: true,
        slots: {
          title: text(),
          why: text('Which part of the problem it solves'),
          done_when: texts('How anyone can tell that it works'),
          priority: oneOf(['must', 'should', 'could']),
          status: oneOf(['planned', 'building', 'done']),
        },
        requiredSlots: ['title', 'done_when', 'priority'],
      },
      'not-now.yaml': {
        slots: { items: texts('What you decided to leave out') },
      },
      'risks.yaml': {
        repeated: true,
        slots: { risk: text(), plan: text('What you will do about it'), owner: text() },
        requiredSlots: ['risk', 'plan'],
      },
      'launch.yaml': {
        slots: { date: date(), audience: text(), stop_if: text('What would make you turn it off') },
      },
    },
    {
      'product.yaml': {
        name: 'Shared shopping list',
        problem: 'Two people buy the same thing, and nobody buys the milk.',
        audience: 'Households of two or more who shop at different times',
        promise: 'Everyone sees what is still needed before they pay.',
        owner: 'Priya',
        status: 'draft',
      },
      'goals.yaml': {
        duplicates: {
          measure: 'Households that report buying something twice in a week',
          today: '4 of 10 in interviews',
          target: '1 of 10',
          by: '2027-06-30',
        },
        return: {
          measure: 'Households that open the list again in week four',
          target: 'Half of them',
          by: '2027-06-30',
        },
      },
      requirements: {
        'share.yaml': {
          title: 'Share a list with one link',
          why: 'Nobody sets up an account just to buy milk.',
          done_when: [
            'A second person can add an item without an account',
            'The owner can turn the link off',
          ],
          priority: 'must',
          status: 'planned',
        },
        'tick.yaml': {
          title: 'Tick an item off for everyone',
          why: 'This is what stops the second carton of milk.',
          done_when: [
            'The tick shows on the other phone within five seconds',
            'A tick made without a connection arrives later',
          ],
          priority: 'must',
          status: 'planned',
        },
        'usual.yaml': {
          title: 'Add the usual items in one tap',
          done_when: ['Items bought three times are suggested'],
          priority: 'should',
          status: 'planned',
        },
      },
      'not-now.yaml': { items: ['Prices and shop comparison', 'Recipes', 'Online ordering'] },
      'risks.yaml': {
        connection: {
          risk: 'Shops often have no signal',
          plan: 'Test in three supermarkets before the first release',
          owner: 'Sam',
        },
      },
      'launch.yaml': {
        date: '2027-04-19',
        audience: 'Twenty households from the interviews',
        stop_if: 'Items disappear from a list',
      },
    },
    'Agree on what to build before anyone builds it. Start with the problem and the promise, then write each requirement with a test that anyone can check.\n\n- **Goals** say what you will count and by when.\n- **Requirements** need at least one entry under “done when”.\n- **Not now** records what you decided to leave out, so it does not come back every week.\n\nThe numbers are examples. T3X checks that the fields are filled in; it does not measure results.',
    '1.1.0'
  ),
  starter(
    'agent-skill',
    'Agent skill',
    'Teach an AI agent one job: when to use it, the steps, and how to check the result.',
    ['ai', 'agents', 'skill', 'ecosystem:t3x'],
    {
      'skill.yaml': {
        required: true,
        slots: {
          name: text('Lowercase words joined by hyphens', {
            pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
            maxLength: 64,
          }),
          description: text('What it does and when to use it. The agent reads this to choose.', {
            maxLength: 1024,
          }),
          goal: text('The result a person should get'),
        },
        requiredSlots: ['name', 'description', 'goal'],
      },
      'use-when.yaml': {
        required: true,
        slots: {
          yes: texts('Requests that should start this skill'),
          no: texts('Requests that look similar but should not'),
        },
        requiredSlots: ['yes', 'no'],
      },
      'inputs.yaml': {
        repeated: true,
        slots: { description: text(), required: flag, if_missing: text() },
        requiredSlots: ['description', 'required'],
      },
      'steps.yaml': {
        required: true,
        repeated: true,
        description: 'Named in the order they run, such as 1-read',
        slots: {
          do: text('One clear instruction'),
          ask_first: { type: 'boolean', description: 'Whether a person must agree before it' },
          done_when: text(),
        },
        requiredSlots: ['do', 'done_when'],
      },
      'rules.yaml': {
        slots: { always: texts(), never: texts() },
      },
      checks: {
        required: true,
        repeated: true,
        description: 'Tests to run before the skill is shared',
        slots: { prompt: text('What a person would write'), expect: texts() },
        requiredSlots: ['prompt', 'expect'],
      },
    },
    {
      'skill.yaml': {
        name: 'release-notes',
        description:
          'Writes release notes from merged changes. Use when someone asks what changed in a version or needs notes for a release.',
        goal: 'Notes that a customer understands, with every line traced to a real change.',
      },
      'use-when.yaml': {
        yes: ['Write the release notes for 2.4', 'What changed since last month?'],
        no: ['Review this pull request', 'Write a blog post about our company'],
      },
      'inputs.yaml': {
        range: {
          description: 'The two versions to compare',
          required: true,
          if_missing: 'Ask which version was released last.',
        },
        audience: {
          description: 'Customers or developers',
          required: false,
          if_missing: 'Write for customers.',
        },
      },
      'steps.yaml': {
        '1-collect': {
          do: 'List every change merged between the two versions.',
          done_when: 'Each change has a link.',
        },
        '2-group': {
          do: 'Group them as New, Better and Fixed. Leave out internal work.',
          done_when: 'Every change is in one group or listed as left out.',
        },
        '3-write': {
          do: 'Write one plain sentence for each change, starting with what a person can now do.',
          done_when: 'No line needs inside knowledge to understand.',
        },
        '4-publish': {
          do: 'Show the draft and publish it after a yes.',
          ask_first: true,
          done_when: 'A person approved the exact text.',
        },
      },
      'rules.yaml': {
        always: ['Link each line to its change', 'Name anything people must do after updating'],
        never: ['Invent a change', 'Promise a future feature'],
      },
      checks: {
        'breaking.yaml': {
          prompt: 'Write the notes for 3.0. One change removes the old login.',
          expect: ['The removed login comes first', 'It says what to do instead'],
        },
        'empty.yaml': {
          prompt: 'Write the notes for 2.4.1. Nothing was merged.',
          expect: ['It says that nothing changed', 'It does not make up a change'],
        },
      },
    },
    'Describe one job for an AI agent well enough that it does it the same way each time.\n\n- **Use when** holds requests that should start the skill, and similar ones that should not.\n- **Steps** each say when they are done. Set “ask first” where a person must agree.\n- **Checks** are prompts to try before you share the skill.\n\nThe name and description follow the limits of the open Agent Skills format: https://agentskills.io/specification. T3X keeps and checks the text. It does not run the skill and does not write a SKILL.md file.'
  ),
  starter(
    'docker-compose',
    'Docker Compose app',
    'A web app and its database, with a second file for the server.',
    ['infrastructure', 'devops', 'homelab', 'configuration', 'ecosystem:docker-compose'],
    {
      'compose.yaml': {
        required: true,
        children: {
          name: { value: text('Project name in Compose', { pattern: '^[a-z0-9][a-z0-9_-]*$' }) },
          services: {
            required: true,
            repeated: true,
            slots: composeService,
            requiredSlots: ['image'],
          },
          volumes: { repeated: true, slots: { driver: text(), name: text() } },
          networks: { repeated: true, slots: { driver: text(), name: text() } },
        },
      },
      'compose.prod.yaml': {
        description: 'Only what differs on the server',
        children: {
          services: { repeated: true, slots: composeService },
        },
      },
    },
    {
      'compose.yaml': {
        name: 'notes',
        services: {
          web: {
            image: 'ghost:5-alpine',
            restart: 'unless-stopped',
            ports: ['127.0.0.1:8080:2368'],
            environment: {
              url: 'http://localhost:8080',
              database__client: 'mysql',
              database__connection__host: 'db',
              database__connection__user: 'ghost',
              database__connection__password: '${DB_PASSWORD:?set DB_PASSWORD in .env}',
              database__connection__database: 'ghost',
            },
            volumes: ['content:/var/lib/ghost/content'],
            depends_on: { db: { condition: 'service_healthy' } },
          },
          db: {
            image: 'mysql:8.0',
            restart: 'unless-stopped',
            environment: {
              MYSQL_DATABASE: 'ghost',
              MYSQL_USER: 'ghost',
              MYSQL_PASSWORD: '${DB_PASSWORD:?set DB_PASSWORD in .env}',
              MYSQL_RANDOM_ROOT_PASSWORD: 'yes',
            },
            volumes: ['database:/var/lib/mysql'],
            healthcheck: {
              test: ['CMD', 'mysqladmin', 'ping', '-h', '127.0.0.1'],
              interval: '10s',
              timeout: '5s',
              retries: 5,
              start_period: '30s',
            },
          },
        },
        volumes: { content: { driver: 'local' }, database: { driver: 'local' } },
      },
      'compose.prod.yaml': {
        services: { web: { restart: 'always', environment: { url: 'https://notes.example.com' } } },
      },
    },
    'A small blog with its database, written the way Compose reads it. Change the images, ports and names for your own app.\n\n1. Open each file and download it under its own name.\n2. Put `DB_PASSWORD=` with your own value in a `.env` file beside them. Never store the password here.\n3. Run `docker compose config --quiet`, then `docker compose up -d`.\n\nOn a server, `docker compose -f compose.yaml -f compose.prod.yaml up -d` reads both files. The second one holds only what is different there.\n\nThe web port is open only on your own computer. The database starts first, and the web app waits until it answers.\n\nT3X checks the declared fields. It does not run Docker, and it does not check that an image exists. Other Compose fields are allowed and listed.\n\nReference: https://docs.docker.com/reference/compose-file/\n\nDocker does not publish or endorse this template.'
  ),
  starter(
    'kubernetes-app',
    'Kubernetes app',
    'A Deployment with health checks and limits, and the Service in front of it.',
    ['infrastructure', 'devops', 'configuration', 'ecosystem:kubernetes'],
    {
      app: {
        required: true,
        children: {
          'deployment.yaml': {
            required: true,
            children: {
              apiVersion: { required: true, value: { type: 'string', const: 'apps/v1' } },
              kind: { required: true, value: { type: 'string', const: 'Deployment' } },
              metadata: { required: true, slots: kubernetesMetadata, requiredSlots: ['name'] },
              spec: {
                required: true,
                slots: {
                  replicas: { type: 'integer', minimum: 0 },
                  selector: object({ matchLabels: { type: 'object' } }),
                  strategy: { type: 'object' },
                },
                requiredSlots: ['selector'],
                children: {
                  template: {
                    required: true,
                    description: 'The pod that every replica runs',
                    children: {
                      metadata: {
                        required: true,
                        slots: { labels: { type: 'object' } },
                        requiredSlots: ['labels'],
                      },
                      spec: {
                        required: true,
                        slots: {
                          securityContext: { type: 'object' },
                          containers: list(
                            'name',
                            {
                              name: text(),
                              image: text('Name with an exact version tag'),
                              ports: list(
                                'containerPort',
                                {
                                  containerPort: { type: 'integer', minimum: 1, maximum: 65535 },
                                  name: text(),
                                  protocol: oneOf(['TCP', 'UDP', 'SCTP']),
                                },
                                ['containerPort']
                              ),
                              env: list('name', { name: text(), value: { type: 'string' } }),
                              resources: object({
                                requests: { type: 'object' },
                                limits: { type: 'object' },
                              }),
                              readinessProbe: { type: 'object' },
                              livenessProbe: { type: 'object' },
                              securityContext: { type: 'object' },
                            },
                            ['name', 'image']
                          ),
                          volumes: list('name', { name: text(), emptyDir: { type: 'object' } }),
                        },
                        requiredSlots: ['containers'],
                      },
                    },
                  },
                },
              },
            },
          },
          'service.yaml': {
            required: true,
            children: {
              apiVersion: { required: true, value: { type: 'string', const: 'v1' } },
              kind: { required: true, value: { type: 'string', const: 'Service' } },
              metadata: { required: true, slots: kubernetesMetadata, requiredSlots: ['name'] },
              spec: {
                required: true,
                slots: {
                  type: oneOf(['ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName']),
                  selector: { type: 'object' },
                  ports: list(
                    'port',
                    {
                      port: { type: 'integer', minimum: 1, maximum: 65535 },
                      targetPort: { description: 'A port number, or the name of a container port' },
                      name: text(),
                      protocol: oneOf(['TCP', 'UDP', 'SCTP']),
                    },
                    ['port']
                  ),
                },
                requiredSlots: ['selector', 'ports'],
              },
            },
          },
        },
      },
    },
    {
      app: {
        'deployment.yaml': {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: { name: 'web', labels: { 'app.kubernetes.io/name': 'web' } },
          spec: {
            replicas: 2,
            selector: { matchLabels: { 'app.kubernetes.io/name': 'web' } },
            strategy: { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } },
            template: {
              metadata: { labels: { 'app.kubernetes.io/name': 'web' } },
              spec: {
                securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
                containers: [
                  {
                    name: 'web',
                    image: 'nginxinc/nginx-unprivileged:1.28-alpine',
                    ports: [{ containerPort: 8080, name: 'http' }],
                    resources: {
                      requests: { cpu: '50m', memory: '64Mi' },
                      limits: { memory: '128Mi' },
                    },
                    readinessProbe: { httpGet: { path: '/', port: 'http' }, periodSeconds: 5 },
                    livenessProbe: {
                      httpGet: { path: '/', port: 'http' },
                      initialDelaySeconds: 10,
                      periodSeconds: 10,
                    },
                    securityContext: {
                      allowPrivilegeEscalation: false,
                      capabilities: { drop: ['ALL'] },
                    },
                  },
                ],
              },
            },
          },
        },
        'service.yaml': {
          apiVersion: 'v1',
          kind: 'Service',
          metadata: { name: 'web', labels: { 'app.kubernetes.io/name': 'web' } },
          spec: {
            type: 'ClusterIP',
            selector: { 'app.kubernetes.io/name': 'web' },
            ports: [{ port: 80, targetPort: 'http', name: 'http' }],
          },
        },
      },
    },
    'A Deployment and its Service, written exactly as Kubernetes reads them. Change the name, the image and the port, and keep the labels the same everywhere.\n\n1. Open each file and download it into a folder named `app`.\n2. Run `kubectl apply --dry-run=server -f app/` to let your cluster check them.\n3. Apply them when you agree with the result.\n\nTwo copies run, an update never takes both away, and the container does not run as root.\n\nT3X checks the declared fields. It does not contact a cluster, and it does not compare the selectors with the labels. Other Kubernetes fields are allowed and listed.\n\nReference: https://kubernetes.io/docs/concepts/workloads/controllers/deployment/\n\nKubernetes does not publish or endorse this template.'
  ),
  starter(
    'weekly-meeting',
    'Weekly meeting',
    'One project for every week: decisions, actions with an owner, and what is still open.',
    ['work', 'planning', 'meeting', 'ecosystem:t3x'],
    {
      'meeting.yaml': {
        required: true,
        slots: {
          name: text(),
          purpose: text('Why this meeting exists'),
          when: text(),
          people: texts(),
        },
        requiredSlots: ['name', 'purpose', 'people'],
      },
      weeks: {
        required: true,
        repeated: true,
        description: 'One file for each meeting, named by year and week, such as 2027-w02.yaml',
        slots: {
          date: date(),
          summary: text('The week in one or two sentences'),
          decisions: texts('What was decided, one decision for each line'),
          actions: list(
            'task',
            { task: text(), owner: text('One person'), due: date(), done: flag },
            ['task', 'owner', 'due', 'done']
          ),
          open: texts('Questions for next week'),
        },
        requiredSlots: ['date', 'summary', 'decisions', 'actions'],
      },
    },
    {
      'meeting.yaml': {
        name: 'Launch team weekly',
        purpose: 'Decide what blocks the launch and who fixes it.',
        when: 'Tuesdays, 30 minutes',
        people: ['Ana', 'Ben', 'Chloe'],
      },
      weeks: {
        '2027-w01.yaml': {
          date: '2027-01-05',
          summary: 'We agreed on a small launch and picked the date.',
          decisions: ['Launch on 2 March', 'Invite 50 customers first'],
          actions: [
            { task: 'Write the invitation', owner: 'Ana', due: '2027-01-08', done: true },
            { task: 'List the 50 customers', owner: 'Ben', due: '2027-01-11', done: true },
          ],
          open: ['Who answers questions on launch day?'],
        },
        '2027-w02.yaml': {
          date: '2027-01-12',
          summary: 'The customer list is ready. Support is now the main gap.',
          decisions: ['Chloe leads support on launch day'],
          actions: [
            { task: 'Write five support answers', owner: 'Chloe', due: '2027-01-18', done: false },
            { task: 'Test the invitation email', owner: 'Ana', due: '2027-01-15', done: false },
          ],
          open: ['Do we need a phone number?'],
        },
      },
    },
    'Keep one project for the whole series, and add an entry each week. The history then shows what changed from week to week.\n\n- **Decisions** say what was decided, one for each line.\n- **Actions** always need one owner and a date.\n- **Open** carries questions into next week.\n\nPaste your notes into the chat and ask for next week’s entry, or type it yourself.\n\nT3X checks that every action has an owner and a date. It does not send reminders.',
    '1.1.0'
  ),
];
