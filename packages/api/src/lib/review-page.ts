import { type DraftActionLedger, operationPaths } from '@t3x-dev/application';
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

/** Address a saved Review by its repository page. The URL needs a configured Web origin. */
export function reviewPage(
  repositoryPath: string | null | undefined,
  number: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): { review_path?: string; review_url?: string } {
  if (!repositoryPath || !number) return {};
  const review_path = `/${repositoryPath.split('/').filter(Boolean).map(encodeURIComponent).join('/')}/reviews/${number}`;
  const origin = webOrigin(env);
  return origin ? { review_path, review_url: origin + review_path } : { review_path };
}

const TURN_URI = /^t3x:\/\/projects\/([^/]+)\/conversations\/([^/]+)\/turns\/([^/]+)$/;

/** The user turn that asked for a generated edit, from the Sources frozen with it. */
function requestedIn(projectId: string, action: DraftActionLedger['actions'][number]) {
  for (const { uri } of action.generation?.preparation.context.sources ?? []) {
    const [, project, conversation, turn] = TURN_URI.exec(uri) ?? [];
    if (!conversation || !turn || project !== encodeURIComponent(projectId)) continue;
    return {
      conversation_id: decodeURIComponent(conversation),
      turn_hash: decodeURIComponent(turn),
    };
  }
}

/** Name what an operation wrote. Adding to a list or an object must not claim its other parts. */
function editedPaths(operation: DraftActionLedger['actions'][number]['operations'][number]) {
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

type ReviewedAction = NonNullable<ReturnType<typeof reviewedDraftActions>>[number];

/** The one sentence that led to an edit. Other project editors read it with the Review. */
function sharedSentence({ reported_source: source }: ReviewedAction) {
  return source && { reported_source: { quote: source.quote } };
}

const covers = (path: string, inner: string) => inner === path || inner.startsWith(`${path}/`);

/** What another project editor may read: the edits that still stand, not what the author tried first. */
export function sharedDraftActions(actions: ReviewedAction[] | undefined) {
  const later: string[] = [];
  const standing: ReviewedAction[] = [];
  for (const action of [...(actions ?? [])].reverse()) {
    if (action.paths.some((path) => !later.some((next) => covers(next, path))))
      standing.unshift(sharedDraftAction(action));
    later.push(...action.paths);
  }
  return actions && standing;
}

/** An edit without its conversation, link, file or nearby text. */
function sharedDraftAction(action: ReviewedAction): ReviewedAction {
  const { source: _conversation, reported_source: _reported, ...edit } = action;
  return { ...edit, ...sharedSentence(action) };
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
