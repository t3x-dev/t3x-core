/**
 * Usage Tracking
 *
 * AI calls are recorded in one place: the inference runtime each request gets. Routes must not
 * record their own calls, or they would be counted twice.
 */

import { countConnectedAppRequest, recordUsage } from '@t3x-dev/storage';
import type { Context, MiddlewareHandler } from 'hono';
import { pinoLogger } from '../middleware/logger';
import { getDB } from './db';
import {
  type InferenceAttempt,
  InferenceExecutionError,
  type InferenceReceipt,
  type InferenceRuntime,
  type InferenceTerminal,
} from './inference';
import { getRequestPrincipal } from './request-principal';

/**
 * Extract user_id from Hono request context (set by auth middleware).
 */
export function getUserId(c: Context): string | null {
  return getRequestPrincipal(c)?.userId ?? null;
}

/** The person whose usage this is. An agent's work counts for the person who gave it access. */
function getUsageOwner(c: Context): string | null {
  const principal = getRequestPrincipal(c);
  return principal?.userId ?? principal?.delegator?.id.replace(/^user:/, '') ?? null;
}

/** Usage is a record of finished work, so a failure to write it never fails that work. */
async function recordInference(c: Context, attempt: InferenceAttempt, receipt: InferenceReceipt) {
  const cost = receipt.providerReportedCost;
  try {
    await recordUsage(await getDB(), {
      user_id: getUsageOwner(c),
      project_id: attempt.scope.projectId,
      endpoint: attempt.feature,
      model: receipt.resolvedModel,
      input_tokens: receipt.usage.inputTokens,
      output_tokens: receipt.usage.outputTokens,
      estimated_cost: cost?.currency.toUpperCase() === 'USD' ? Number(cost.amount) : undefined,
    });
  } catch (err) {
    pinoLogger.warn({ err, feature: attempt.feature }, 'Failed to record token usage');
  }
}

function receiptOf(terminal: InferenceTerminal): InferenceReceipt | undefined {
  if (terminal.kind === 'receipt') return terminal.receipt;
  return terminal.kind === 'uncertain' ? terminal.partialReceipt : undefined;
}

/** Give one request a runtime that records the tokens of every AI call made through it. */
export function recordInferenceUsage(c: Context, runtime: InferenceRuntime): InferenceRuntime {
  return {
    async execute(input, invoke) {
      try {
        const execution = await runtime.execute(input, invoke);
        await recordInference(c, execution.attempt, execution.receipt);
        return execution;
      } catch (error) {
        const receipt =
          error instanceof InferenceExecutionError ? receiptOf(error.terminal) : undefined;
        if (receipt) await recordInference(c, (error as InferenceExecutionError).attempt, receipt);
        throw error;
      }
    },
    async stream(input, invoke) {
      const stream = await runtime.stream(input, invoke);
      const terminal = stream.terminal.then(async (value) => {
        const receipt = receiptOf(value);
        if (receipt) await recordInference(c, stream.attempt, receipt);
        return value;
      });
      return { ...stream, terminal };
    },
  };
}

const APP_CREDENTIALS = ['api_key', 'pat', 'mcp', 'agent'];
/** MCP asks this before every tool call, so counting it would double each one. */
const CREDENTIAL_CHECK = '/api/v1/auth/me/credential';

/** Count requests that arrive with a key, which is how apps outside T3X connect. */
export const connectedAppUsageMiddleware: MiddlewareHandler = async (c, next) => {
  const credential = getRequestPrincipal(c)?.credential;
  if (
    credential?.id &&
    APP_CREDENTIALS.includes(credential.kind) &&
    c.req.path !== CREDENTIAL_CHECK
  ) {
    const { id: key_id, projectId: project_id } = credential;
    getDB()
      .then((db) => countConnectedAppRequest(db, { key_id, user_id: getUsageOwner(c), project_id }))
      .catch((err) => pinoLogger.warn({ err }, 'Failed to count a connected app request'));
  }
  await next();
};
