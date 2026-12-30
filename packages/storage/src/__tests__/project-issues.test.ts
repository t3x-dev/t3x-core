import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  addProjectIssueEvent,
  closeFixedIssues,
  createProjectIssue,
  findProjectIssue,
  fixedIssueNumbers,
  listFixingPullRequests,
  listProjectIssueEvents,
} from '../queries/project-issues';
import { insertProject } from '../queries/projects';
import { createPullRequest } from '../queries/pull-requests';
import { createTestDB, testData } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;
let projectId: string;

beforeAll(async () => {
  ({ db, cleanup } = await createTestDB());
  projectId = (await insertProject(db, testData.project({ name: 'Issues' }))).projectId;
});
afterAll(async () => cleanup?.());

const raise = (title: string) =>
  createProjectIssue(db, { projectId, title, body: '', about: null, authorId: 'human:mia' });
const propose = (sourceBranch: string, description: string) =>
  createPullRequest(db, {
    projectId,
    title: sourceBranch,
    description,
    sourceBranch,
    targetBranch: 'main',
    sourceCommitHash: 'sha256:s',
    targetBaseCommitHash: 'sha256:t',
    authorId: 'human:mia',
  });

it('gives issues and pull requests one count, also when they are created together', async () => {
  const created = await Promise.all([
    raise('a'),
    propose('one', ''),
    raise('b'),
    propose('two', ''),
    raise('c'),
  ]);
  expect(created.map(({ number }) => number).sort()).toEqual([1, 2, 3, 4, 5]);
});

it('reads the numbers that a text says it fixes', () => {
  expect(fixedIssueNumbers('Fixes #5, closes: #7 and resolved #5. See #8. prefix #9')).toEqual([
    5, 7,
  ]);
  expect(fixedIssueNumbers('fixes #50 fix #0 fixes#6')).toEqual([50]);
});

it('finds the pull requests that fix an issue, and no other number', async () => {
  const { number } = await raise('Too far');
  const fixing = await propose('fix', `A closer hotel.\nFixes #${number}`);
  await propose('other', `Fixes #${number}0 and see #${number}`);
  expect(await listFixingPullRequests(db, projectId, number)).toEqual([
    { number: fixing.number, title: 'fix', status: 'open' },
  ]);
});

it('closes open issues once and says which pull request did it', async () => {
  const { number } = await raise('Wrong date');
  const close = () =>
    closeFixedIssues(db, {
      projectId,
      numbers: [number, 9999],
      pullRequestNumber: 2,
      actorId: 'human:tom',
    });
  expect(await close()).toEqual([number]);
  expect(await close()).toEqual([]);
  const event = { projectId, number, body: 'Still wrong', actorId: 'human:mia' };
  expect(await addProjectIssueEvent(db, { ...event, kind: 'closed' })).toBe(false);
  expect(await addProjectIssueEvent(db, { ...event, kind: 'answer' })).toBe(true);
  expect(await addProjectIssueEvent(db, { ...event, kind: 'reopened' })).toBe(true);
  expect(await findProjectIssue(db, projectId, number)).toMatchObject({ status: 'open' });
  expect(
    (await listProjectIssueEvents(db, projectId, number)).map(({ kind, pullRequestNumber }) => [
      kind,
      pullRequestNumber,
    ])
  ).toEqual([
    ['closed', 2],
    ['answer', null],
    ['reopened', null],
  ]);
});
