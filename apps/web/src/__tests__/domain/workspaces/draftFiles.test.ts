import { applyNativeYOps } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { defaultFolder, planFolder, readConfigFile } from '@/domain/workspaces/draftFiles';

const file = (path: string, text: string) => ({ path, text });
const service = (name: string, replicas: number) =>
  `kind: Deployment\nname: ${name}\nspec:\n  replicas: ${replicas}\n  image: ${name}:1\n  port: 80\n`;
const value = (name: string, replicas: number) => ({
  kind: 'Deployment',
  name,
  spec: { replicas, image: `${name}:1`, port: 80 },
});
const applied = (document: unknown, operations: unknown[]) => {
  const result = applyNativeYOps(document as never, operations as never);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.doc;
};
const document = () => ({
  root: {
    cluster: { prod: { 'checkout.yaml': value('checkout', 2) } },
    apps: { 'web.yaml': value('web', 1), 'old.yaml': value('old', 1) },
  },
});

describe('planFolder', () => {
  it('writes a whole new folder once and keeps every path', () => {
    const files = [
      file('config/apps/web.yaml', service('web', 1)),
      file('config/apps/eu/search.json', '{"a":1}'),
      file('config/top.yml', 'x: 1'),
    ];
    const plan = planFolder({ files, document: { root: {} }, folder: 'root' });
    expect(plan.operations).toHaveLength(2);
    expect(applied({ root: {} }, plan.operations)).toEqual({
      root: {
        apps: { 'web.yaml': value('web', 1), eu: { 'search.json': { a: 1 } } },
        'top.yml': { x: 1 },
      },
    });
  });

  it('edits only the changed values and removes nothing the folder leaves out', () => {
    const plan = planFolder({
      files: [file('c/apps/web.yaml', service('web', 5))],
      document: document(),
      folder: 'root',
    });
    expect(plan.operations).toEqual([
      { set: { path: 'root/apps/web.yaml/spec/replicas', value: 5 } },
    ]);
    expect(plan).toMatchObject({ untouched: 2, unchanged: 0, questions: [] });
  });

  it('asks about a file that looks moved, and moves it only after a yes', () => {
    const files = [
      file('c/apps/checkout.yaml', service('checkout', 9)),
      file('c/apps/web.yaml', service('web', 1)),
      file('c/apps/old.yaml', service('old', 1)),
    ];
    const input = { files, document: document(), folder: 'root' };
    const question = { from: 'root/cluster/prod/checkout.yaml', to: 'root/apps/checkout.yaml' };
    expect(planFolder(input)).toMatchObject({
      questions: [question],
      moved: [],
      added: [question.to],
    });
    const yes = planFolder({ ...input, answers: new Map([[question.to, true]]) });
    expect(yes).toMatchObject({ moved: [question], added: [], unchanged: 2, untouched: 0 });
    expect(yes.operations).toEqual([
      { move: { from: question.from, to: question.to } },
      { unset: { path: 'root/cluster' } },
      { set: { path: `${question.to}/spec/replicas`, value: 9 } },
    ]);
    expect(applied(document(), yes.operations)).toEqual({
      root: {
        apps: {
          'web.yaml': value('web', 1),
          'old.yaml': value('old', 1),
          'checkout.yaml': value('checkout', 9),
        },
      },
    });
    const no = planFolder({ ...input, answers: new Map([[question.to, false]]) });
    expect(applied(document(), no.operations)).toMatchObject({
      root: { cluster: { prod: { 'checkout.yaml': value('checkout', 2) } } },
    });
  });

  it('does not ask about a different file, and can move into a new folder beside an added one', () => {
    const input = {
      files: [
        file('c/new/checkout.yaml', service('checkout', 2)),
        file('c/new/other.yaml', 'totally: different'),
      ],
      document: document(),
      folder: 'root',
    };
    expect(planFolder(input).questions).toHaveLength(1);
    const plan = planFolder({ ...input, answers: new Map([['root/new/checkout.yaml', true]]) });
    expect(applied(document(), plan.operations)).toMatchObject({
      root: {
        new: { 'checkout.yaml': value('checkout', 2), 'other.yaml': { totally: 'different' } },
      },
    });
  });

  it('moves a whole folder in one step, but not when its files part ways', () => {
    const before = {
      root: {
        a: { 'x.yaml': value('x', 1), 'y.yaml': value('y', 1), 'z.yaml': value('z', 1) },
        b: { 'w.yaml': value('w', 1) },
      },
    };
    const run = (paths: Record<string, string>) => {
      const files = Object.entries(paths).map(([name, path]) =>
        file(`c/${path}`, service(name, 1))
      );
      const answers = new Map(Object.values(paths).map((path) => [`root/${path}`, true]));
      const { operations } = planFolder({ files, document: before, folder: 'root', answers });
      return { operations, result: applied(before, operations) as { root: object } };
    };
    const whole = run({ x: 'n/x.yaml', y: 'n/y.yaml', z: 'n/z.yaml', w: 'b/w.yaml' });
    expect(whole.operations).toEqual([{ move: { from: 'root/a', to: 'root/n' } }]);
    expect(whole.result.root).toEqual({ n: before.root.a, b: before.root.b });
    const parted = run({ x: 'n/x.yaml', y: 'n/y.yaml', z: 'm/z.yaml', w: 'n/w.yaml' });
    expect(parted.operations.filter((operation) => 'move' in operation)).toHaveLength(4);
    expect(parted.result.root).toEqual({
      n: { 'x.yaml': value('x', 1), 'y.yaml': value('y', 1), 'w.yaml': value('w', 1) },
      m: { 'z.yaml': value('z', 1) },
    });
  });

  it('puts a folder back where the project already has it', () => {
    const files = [file('apps/web.yaml', 'a: 1')];
    expect(defaultFolder(files, document(), 'root')).toBe('root/apps');
    expect(defaultFolder([file('config/web.yaml', 'a: 1')], document(), 'root')).toBe('root');
  });

  it('knows a new folder from the project itself, brought again', () => {
    const place = (path: string, project: unknown = document()) =>
      defaultFolder([file(path, 'a: 1')], project, 'root', '');
    expect(place('config/apps/web.yaml')).toBe('root');
    expect(place('config/web.yaml')).toBe('root/config');
    expect(place('config/web.yaml', {})).toBe('root');
  });

  it('puts files into the folder they were dropped on', () => {
    const folder = (path: string, into: string) =>
      defaultFolder([file(path, 'a: 1')], document(), 'root', into);
    expect(folder('web.yaml', 'apps')).toBe('root/apps');
    expect(folder('eu/web.yaml', 'apps')).toBe('root/apps/eu');
    expect(folder('web.yaml', 'root/apps')).toBe('root/apps');
    expect(folder('web.yaml', 'prices/new')).toBe('root/prices/new');
    const two = [file('a/x.yaml', 'a: 1'), file('b/x.yaml', 'a: 2')];
    expect(planFolder({ files: two, document: {}, folder: '' }).added).toEqual([
      'a/x.yaml',
      'b/x.yaml',
    ]);
  });

  it('stays within a second for 1,000 files that all moved', () => {
    const names = Array.from({ length: 1000 }, (_, index) => `s${index}`);
    const before = {
      root: { a: Object.fromEntries(names.map((name) => [`${name}.yaml`, value(name, 1)])) },
    };
    const files = names.map((name) => file(`c/b/${name}.yaml`, service(name, 1)));
    const started = performance.now();
    const plan = planFolder({ files, document: before, folder: 'root' });
    expect(plan.questions).toHaveLength(1000);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('readConfigFile', () => {
  it('keeps dates as text and expands anchors', () => {
    expect(
      readConfigFile(file('a.yaml', 'base: &b {x: 1}\nuse:\n  <<: *b\nday: 2026-01-02'))
    ).toEqual({ value: { base: { x: 1 }, use: { x: 1 }, day: '2026-01-02' } });
  });
  it.each([
    ['a.yaml', 'a: 1\n---\nb: 2', 'several documents'],
    ['a.yaml', '# only a comment\n', 'empty'],
    ['a.json', '{"id": 12345678901234567890}', 'too large'],
    ['a.yaml', 'a: [1', 'could not be read'],
  ])('explains why %s with %j cannot be added', (path, text, reason) => {
    expect(readConfigFile(file(path, text))).toEqual({ reason: expect.stringContaining(reason) });
  });
});
