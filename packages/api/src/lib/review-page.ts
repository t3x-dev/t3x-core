import { type DraftActionLedger, operationPaths } from '@t3x-dev/application';
import { isYOpsStep } from '@t3x-dev/core';
import type { ChangeSource } from '@t3x-dev/storage';

/** The Web origin is deployment configuration. Never infer it from a request header. */
function webOrigin(env: NodeJS.ProcessEnv): string | undefined {
  const value = env.T3X_WEB_URL || env.T3X_MCP_OAUTH_ISSUER;
  if (!value) return;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

const repositoryPage = (path: string) =>
  `/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;

/** Address the Share window of a repository, where a person looks at a proposed design. */
export function sharePage(
  repositoryPath: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): { share_path?: string; share_url?: string } {
  if (!repositoryPath) return {};
  const share_path = `${repositoryPage(repositoryPath)}?share=page`;
  const origin = webOrigin(env);
  return origin ? { share_path, share_url: origin + share_path } : { share_path };
}

/** Address a saved Review by its repository page. The URL needs a configured Web origin. */
export function reviewPage(
  repositoryPath: string | null | undefined,
  number: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): { review_path?: string; review_url?: string } {
  if (!repositoryPath || !number) return {};
  const review_path = `${repositoryPage(repositoryPath)}/reviews/${number}`;
  const origin = webOrigin(env);
  return origin ? { review_path, review_url: origin + review_path } : { review_path };
}

/** Address a pull request, where a person reads it before an app asks to merge. */
export function pullRequestPage(
  repositoryPath: string | null | undefined,
  number: number,
  env: NodeJS.ProcessEnv = process.env
): { page_path?: string; page_url?: string } {
  if (!repositoryPath) return {};
  const page_path = `${repositoryPage(repositoryPath)}/pull-requests?pr=${number}`;
  const origin = webOrigin(env);
  return origin ? { page_path, page_url: origin + page_path } : { page_path };
}

const TURN_URI = /^t3x:\/\/projects\/([^/]+)\/conversations\/([^/]+)\/turns\/([^/]+)$/;

/** Words T3X found in that turn before it accepted the edit. Generation refuses any other quote. */
function quotedFrom(uri: string, action: DraftActionLedger['actions'][number]): string[] {
  const quotes = (action.generation?.preparation.bindings ?? [])
    .flatMap((binding) => binding.evidence ?? [])
    .flatMap(({ resource, locator }) => {
      if (resource.uri !== uri || locator?.scheme !== 't3x.text-quote/v1') return [];
      const { value } = locator;
      return value && typeof value === 'object' && !Array.isArray(value) && value.quote
        ? [value.quote]
        : [];
    });
  return [...new Set(quotes.filter((quote) => typeof quote === 'string'))];
}

/** The user turn that asked for a generated edit, from the Sources frozen with it. */
function requestedIn(projectId: string, action: DraftActionLedger['actions'][number]) {
  for (const { uri } of action.generation?.preparation.context.sources ?? []) {
    const [, project, conversation, turn] = TURN_URI.exec(uri) ?? [];
    if (!conversation || !turn || project !== encodeURIComponent(projectId)) continue;
    const quotes = quotedFrom(uri, action);
    return {
      conversation_id: decodeURIComponent(conversation),
      turn_hash: decodeURIComponent(turn),
      ...(quotes.length ? { quotes } : {}),
    };
  }
}

/** Name what an operation wrote. Adding to a list or an object must not claim its other parts. */
function editedPaths(operation: DraftActionLedger['actions'][number]['operations'][number]) {
  if (isYOpsStep(operation)) {
    const paths = operationPaths([operation]);
    if (!('add' in operation) || operation.name !== undefined) return paths;
    const { add } = operation;
    const key = add && typeof add === 'object' && !Array.isArray(add) && add.key;
    return typeof key === 'string' ? [`${paths[0]}/[key=${JSON.stringify(key)}]`] : paths;
  }
  if ('clone' in operation) return [operation.clone.to];
  if ('populate' in operation) {
    const { path, values } = operation.populate;
    return Object.keys(values).map((key) => `${path}/${JSON.stringify(key)}`);
  }
  if ('append' in operation) {
    const { path, value } = operation.append;
    const key = value && typeof value === 'object' && !Array.isArray(value) && value.key;
    if (typeof key === 'string') return [`${path}/[key=${JSON.stringify(key)}]`];
  }
  return operationPaths([operation]);
}

/** Who changed the reviewed Draft and why, read from the ledger frozen with the Review. */
export function reviewedDraftActions(
  projectId: string,
  ledger: DraftActionLedger | undefined,
  reported: Map<string, ChangeSource> = new Map()
) {
  return ledger?.actions.map((action) => {
    const { actionId, channel, actor, reason, publishedAt } = action;
    const source = requestedIn(projectId, action);
    const quoted = reported.get(actionId);
    return {
      action_id: actionId,
      channel,
      actor: {
        kind: actor.kind,
        id: actor.id,
        ...(actor.delegator
          ? { delegator: { kind: actor.delegator.kind, id: actor.delegator.id } }
          : {}),
      },
      ...(reason ? { reason } : {}),
      paths: [...new Set(action.operations.flatMap(editedPaths))],
      ...(source ? { source } : {}),
      ...(quoted
        ? {
            reported_source: {
              quote: quoted.quote,
              ...(quoted.url ? { url: quoted.url } : {}),
              ...(quoted.file
                ? {
                    file: {
                      material_id: quoted.file.materialId,
                      name: quoted.file.name,
                      ...(quoted.file.page ? { page: quoted.file.page } : {}),
                      check: quoted.file.check,
                      added_by_agent: quoted.file.addedByAgent,
                      ...(quoted.file.before ? { before: quoted.file.before } : {}),
                      ...(quoted.file.after ? { after: quoted.file.after } : {}),
                    },
                  }
                : {}),
              ...(quoted.confirmation
                ? {
                    confirmation: {
                      actor_id: quoted.confirmation.actorId,
                      confirmed_at: quoted.confirmation.confirmedAt,
                    },
                  }
                : {}),
            },
          }
        : {}),
      published_at: publishedAt,
    };
  });
}
