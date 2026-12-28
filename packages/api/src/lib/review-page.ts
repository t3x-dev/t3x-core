import type { DraftActionLedger } from '@t3x-dev/application';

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

/** Who changed the reviewed Draft and why, read from the ledger frozen with the Review. */
export function reviewedDraftActions(ledger: DraftActionLedger | undefined) {
  return ledger?.actions.map(({ actionId, channel, actor, reason, publishedAt }) => ({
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
    published_at: publishedAt,
  }));
}
