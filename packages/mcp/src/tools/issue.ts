import { type ProjectIssueDetail, T3xApiError } from '@t3x-dev/api-client';
import { REPOSITORY, repositoryProject } from './repository-location.js';
import { withTransitionApi } from './transition/index.js';
import type { ToolDef, ToolHandler } from './types.js';

const ACTIONS = ['raise', 'answer', 'close', 'reopen'] as const;

export const issueDef: ToolDef = {
  name: 't3x_issue',
  description: [
    'Write an issue: a question or a problem about one value, one section or the whole repository. An issue changes no content. T3X shows that you wrote it for the person.',
    'raise needs title. answer and close need number and body: for close, the body is the reason. reopen needs number.',
    'Write one only when the person asks for it. Read issues with t3x_query.',
    'To fix an issue, make the change on a branch and put "Fixes #5" in the description of its pull request. The merge then closes the issue by itself.',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      repository: REPOSITORY,
      action: { type: 'string', enum: [...ACTIONS] },
      number: { type: 'integer', minimum: 1, description: 'Number of the issue.' },
      title: { type: 'string', maxLength: 200, description: 'For raise: the problem, in short.' },
      body: { type: 'string', maxLength: 10000 },
      about: {
        type: 'object',
        description: 'For raise: the value or section it is about. Leave it out for the whole.',
        properties: {
          path: { type: 'string', description: 'The path from t3x_read.' },
          branch: { type: 'string', description: 'Default main.' },
        },
        required: ['path'],
        additionalProperties: false,
      },
    },
    required: ['repository', 'action'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
};

const invalid = (message: string) => new T3xApiError('INVALID_ARGUMENT', message, 400);
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

const describe = ({ number, title, status, about, events }: ProjectIssueDetail) => ({
  number,
  title,
  status,
  ...(about && { about: { path: about.path, branch: about.branch } }),
  answers: events.filter(({ kind }) => kind === 'answer').length,
});

export const issueHandler: ToolHandler = async (args) =>
  withTransitionApi(async (client) => {
    const { action, number, title, body, about } = args;
    if (!ACTIONS.includes(action as never))
      throw invalid(`action must be one of ${ACTIONS.join(', ')}.`);
    if (action === 'raise') {
      if (!text(title)) throw invalid('raise needs a title.');
    } else if (!Number.isSafeInteger(number) || (number as number) < 1)
      throw invalid(`${action} needs the number of the issue.`);
    if ((action === 'answer' || action === 'close') && !text(body))
      throw invalid(`${action} needs a body${action === 'close' ? ' with the reason' : ''}.`);
    const projectId = await repositoryProject(client, args.repository);
    if (action === 'raise')
      return describe(
        await client.raiseIssue(projectId, {
          title: title as string,
          ...(text(body) && { body }),
          ...(about !== undefined && { about: about as { path: string } }),
        })
      );
    const kind = { answer: 'answer', close: 'closed', reopen: 'reopened' } as const;
    return describe(
      await client.changeIssue(projectId, number as number, {
        kind: kind[action as keyof typeof kind],
        ...(text(body) && { body }),
      })
    );
  });
