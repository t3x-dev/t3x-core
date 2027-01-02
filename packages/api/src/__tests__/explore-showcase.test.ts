import { ExploreShowcaseSchema, type ShowcaseItem } from '@t3x-dev/api-client';
import { type ApiKey, yvalueToTrees } from '@t3x-dev/core';
import { type AnyDB, insertPersonalNamespace, projects, users } from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { templateEditorial } from '../lib/explore-editorial';
import { countRules, whatChanged } from '../lib/explore-showcase';
import { schemaEditorPicks } from '../lib/schema-editor-picks';
import { featuredSchemaStarters } from '../lib/schema-featured-starters';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { exploreShowcaseRoutes } from '../routes/explore-showcase.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { setupTestDB } from './setup';
import { commitSemanticFixture } from './transition-fixture';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

const starter = (slug: string) =>
  featuredSchemaStarters.find(({ canonicalName }) => canonicalName === `t3x/${slug}`)!.starter;
// biome-ignore lint/suspicious/noExplicitAny: Examples are plain JSON of many shapes.
type Example = any;

describe('what the editors say about a template', () => {
  it('covers exactly the templates that Discover picks, with three choices', () => {
    expect(Object.keys(templateEditorial).sort()).toEqual(
      schemaEditorPicks.map(({ canonicalName }) => canonicalName).sort()
    );
    expect(Object.values(templateEditorial).filter(({ choice }) => choice)).toHaveLength(3);
  });

  it('is true of the finished examples', () => {
    const trip = starter('trip-plan') as Example;
    expect(trip.days['day-2.yaml'].rain_plan && trip.days['day-3.yaml'].rain_plan).toBeTruthy();
    const steps = Object.values((starter('agent-skill') as Example)['steps.yaml']) as Example[];
    expect(steps.at(-1)).toMatchObject({ ask_first: true, do: expect.stringContaining('publish') });
    expect(Object.keys((starter('agent-skill') as Example).checks)).toHaveLength(2);
    expect((starter('product-plan') as Example)['launch.yaml'].stop_if).toBeTruthy();
    const { web, db: database } = (starter('docker-compose') as Example)['compose.yaml'].services;
    expect(web.depends_on.db.condition).toBe('service_healthy');
    expect(database.environment.MYSQL_PASSWORD).toMatch(/^\$\{DB_PASSWORD/);
    const { spec } = (starter('kubernetes-app') as Example).app['deployment.yaml'];
    expect(spec.replicas).toBe(2);
    expect(spec.strategy.rollingUpdate.maxUnavailable).toBe(0);
    expect(spec.template.spec.securityContext.runAsNonRoot).toBe(true);
    expect(spec.template.spec.containers[0].resources.limits.memory).toBeTruthy();
  });
});

it('counts what a structure checks', () => {
  expect(countRules(null)).toBe(0);
  expect(
    countRules({
      nodes: {
        'trip.yaml': {
          required: true,
          slots: {
            goal: { type: 'string', minLength: 1 },
            status: { type: 'string', enum: ['a', 'b'] },
            days: { type: 'array', itemKey: 'date', items: { requiredProperties: ['date'] } },
          },
          requiredSlots: ['goal'],
          children: { inner: { required: true } },
        },
      },
    })
  ).toBe(6);
});

it('finds the first value people changed and the parts they added', () => {
  const before = { trip: { place: 'Kyoto', days: 4 }, days: { one: { title: 'Arrive' } } };
  expect(whatChanged(before, before)).toEqual({ changed: null, added: [] });
  expect(
    whatChanged(before, {
      trip: { place: 'Porto', days: 5 },
      days: { one: { title: 'Arrive' }, two: { title: 'Port' } },
    })
  ).toEqual({
    changed: { path: ['trip', 'place'], before: 'Kyoto', after: 'Porto' },
    added: ['two'],
  });
});

describe('the showcase', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const people = { ana: 'user_ana', ben: 'user_ben' };

  function as(person?: string, kind: 'human' | 'service' = 'human') {
    const app = new Hono();
    app.use('*', async (c, next) => {
      if (person)
        c.set('apiKey', {
          id: `ak_${person}`,
          user_id: person,
          project_id: null,
          principal_kind: kind,
          transition_scopes: [],
          key_prefix: 'test',
          name: 'test',
        } as ApiKey);
      return next();
    });
    app.route('/', projectRoutes);
    app.route('/', exploreShowcaseRoutes);
    return app;
  }
  const items = async (): Promise<ShowcaseItem[]> => {
    const response = await as().request('/v1/public/explore/showcase');
    expect(response.status).toBe(200);
    return ExploreShowcaseSchema.parse((await response.json()).data).items;
  };
  const find = async (id: string) => (await items()).find((item) => item.id === id);
  const send = (method: string, body: unknown) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const like = async (app: ReturnType<typeof as>, id: string, liked: boolean) => {
    const response = await app.request('/v1/explore/likes', send('PUT', { id, liked }));
    return { status: response.status, data: (await response.json()).data };
  };
  const show = (projectId: string, publicReading: 'values' | 'introduction') =>
    db
      .update(projects)
      .set({ visibility: 'public', publicReading } as Example)
      .where(eq(projects.projectId, projectId));

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    ({ db, cleanup } = await setupTestDB());
    for (const [name, id] of Object.entries(people)) {
      await db.insert(users).values([{ id }]);
      await insertPersonalNamespace(db, { slug: name, ownerUserId: id });
    }
    await ensureBuiltInYSchemaArtifacts(db);
  });
  afterAll(async () => {
    if (originalAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuth;
    await cleanup?.();
  });

  it('shows the six templates with their strengths, before anyone used them', async () => {
    const shown = await items();
    expect(shown.map(({ id }) => id)).toEqual(schemaEditorPicks.map((pick) => pick.canonicalName));
    for (const item of shown) {
      expect(item).toMatchObject({ kind: 'template', path: `/${item.id}`, versions: 1 });
      expect(item.strengths).toHaveLength(3);
      expect(item.rules).toBeGreaterThan(5);
      expect(item.values).toBeGreaterThan(10);
      expect(item.uses.total + item.likes.total).toBe(0);
      expect(item.example).toBeTruthy();
    }
    expect(shown.find(({ id }) => id === 't3x/trip-plan')?.parts).toBe(8);
  });

  it('counts each person’s like once and lets them take it back', async () => {
    const [ana, ben] = [as(people.ana), as(people.ben)];
    expect(await like(ana, 't3x/trip-plan', true)).toEqual({
      status: 200,
      data: { liked: true, likes: 1 },
    });
    expect((await like(ana, 't3x/trip-plan', true)).data.likes).toBe(1);
    expect((await like(ben, 't3x/trip-plan', true)).data.likes).toBe(2);
    expect((await find('t3x/trip-plan'))?.likes).toEqual({ total: 2, week: [0, 0, 0, 0, 0, 0, 2] });
    const mine = await (await ana.request('/v1/explore/likes')).json();
    expect(mine.data.ids).toEqual(['t3x/trip-plan']);
    expect((await like(ana, 't3x/trip-plan', false)).data).toEqual({ liked: false, likes: 1 });
  });

  it('refuses likes from guests and apps, and on what is not public', async () => {
    expect((await like(as(), 't3x/trip-plan', true)).status).toBe(403);
    expect((await like(as(people.ana, 'service'), 't3x/trip-plan', true)).status).toBe(403);
    expect((await like(as(people.ana), 't3x/unknown', true)).status).toBe(404);
  });

  it('counts a use, and shows what the new project made different once it is public', async () => {
    const response = await as(people.ana).request(
      '/v1/projects',
      send('POST', {
        name: 'Band-on-tour',
        template: { name: 't3x/trip-plan', version: '1.1.0', with_content: true },
      })
    );
    expect(response.status).toBe(201);
    const projectId = (await response.json()).data.project_id as string;
    expect((await find('t3x/trip-plan'))?.uses).toEqual({ total: 1, week: [0, 0, 0, 0, 0, 0, 1] });
    expect(await find(projectId)).toBeUndefined();
    expect((await like(as(people.ben), projectId, true)).status).toBe(404);

    await show(projectId, 'introduction');
    expect(await find(projectId)).toBeUndefined();

    await show(projectId, 'values');
    expect(await find(projectId)).toMatchObject({
      kind: 'project',
      title: 'Band-on-tour',
      parts: 8,
      example: null,
      madeFrom: null,
    });
    expect((await find(projectId))?.rules).toBe((await find('t3x/trip-plan'))?.rules);
    expect((await like(as(people.ben), projectId, true)).data.likes).toBe(1);

    const tour = structuredClone(starter('trip-plan')) as Example;
    tour['trip.yaml'].destination = 'Nine cities';
    tour['venues.yaml'] = { porto: { name: 'Hard Club' } };
    await commitSemanticFixture(db, {
      projectId,
      content: { trees: yvalueToTrees({ trip_plan: tour } as never), relations: [] },
    });
    expect((await find(projectId))?.madeFrom).toEqual({
      title: 'Trip plan',
      path: '/t3x/trip-plan',
      changed: {
        path: expect.arrayContaining(['trip.yaml', 'destination']),
        before: 'Kyoto, Japan',
        after: 'Nine cities',
      },
      added: ['venues.yaml'],
    });

    await db
      .update(projects)
      .set({ visibility: 'private', publicReading: 'introduction' })
      .where(eq(projects.projectId, projectId));
    expect(await find(projectId)).toBeUndefined();
    expect((await like(as(people.ben), projectId, false)).data.likes).toBe(0);
  });

  it('counts each person once, and never on their own project', async () => {
    const start = (person: string, name: string, more: object) =>
      as(person).request('/v1/projects', send('POST', { name, ...more }));
    const template = { name: 't3x/trip-plan', version: '1.1.0', with_content: true };
    const uses = async () => (await find('t3x/trip-plan'))?.uses.total;
    const before = (await uses()) ?? 0;
    const created = await start(people.ana, 'Second-trip', { template });
    expect(await uses()).toBe(before);
    await start(people.ben, 'Bens-trip', { template });
    expect(await uses()).toBe(before + 1);

    const projectId = (await created.json()).data.project_id as string;
    await show(projectId, 'values');
    const from = { copy: { project_id: projectId, with_content: true } };
    expect((await start(people.ana, 'Own-copy', from)).status).toBe(201);
    expect((await find(projectId))?.uses.total).toBe(0);
    expect((await start(people.ben, 'Bens-copy', from)).status).toBe(201);
    expect((await find(projectId))?.uses.total).toBe(1);
  });

  it('shows a public project without a structure by what it holds', async () => {
    const response = await as(people.ben).request('/v1/projects', send('POST', { name: 'Notes' }));
    const projectId = (await response.json()).data.project_id as string;
    await show(projectId, 'values');
    expect(await find(projectId)).toBeUndefined();
    await commitSemanticFixture(db, {
      projectId,
      content: {
        trees: [
          { key: 'garden', slots: { bed: 'North' }, children: [] },
          { key: 'seeds', slots: { bean: 'Runner' }, children: [] },
        ],
        relations: [],
      },
    });
    expect(await find(projectId)).toMatchObject({
      rules: 0,
      parts: 2,
      values: 2,
      strengths: ['2 parts you can open and use'],
    });
  });
});
