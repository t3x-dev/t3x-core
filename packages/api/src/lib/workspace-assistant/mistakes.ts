import { type LLMPrompt, LLMProviderError, promptTextLength } from '@t3x-dev/core';
import { InferenceExecutionError } from '../inference';
import {
  ProposalGenerationContextError,
  ProposalGenerationDraftError,
} from '../proposal-generation';

/** How often one reply may correct itself before it has to answer with what it has. */
export const MAX_MISTAKES = 3;

/** The model asked for something that a tool cannot do. Nothing ran, so it can ask again. */
export class AssistantInputError extends TypeError {}

/**
 * What the model may read about a failed tool call, so that it can correct the call itself.
 * Only mistakes in the call or in a generated edit qualify. Authorization, version, storage and
 * provider failures are not the model's to solve and still end the reply.
 */
export function mistakeFeedback(name: string, failure: unknown) {
  const cause = failure instanceof InferenceExecutionError ? failure.cause : failure;
  if (!(cause instanceof Error)) return;
  if (name === 'showSchemaChangeCard' && cause.message.startsWith('INVALID_SCHEMA:'))
    return {
      status: 'invalid_definition',
      error: cause.message,
      guidance:
        'No card was saved. Correct only the definition representation using native slots and children, keeping the requested action and target unchanged; otherwise ask the user for clarification.',
    };
  if (cause instanceof AssistantInputError)
    return {
      status: 'invalid_input',
      error: cause.message.slice(0, 2_000),
      guidance: 'Nothing was run or changed. Correct the input, or use another tool.',
    };
  if (
    name === 'requestProposal' &&
    (cause instanceof ProposalGenerationDraftError ||
      cause instanceof ProposalGenerationContextError ||
      (cause instanceof LLMProviderError &&
        (cause.code === 'SCHEMA_MISMATCH' || cause.code === 'INVALID_JSON')))
  )
    return {
      status: 'not_proposed',
      error: cause.message.slice(0, 2_000),
      guidance:
        'No proposal was created and the Draft is unchanged. Read the exact paths, allowed fields or pages that the error is about, then request a corrected or smaller edit. Ask the user if the request itself is unclear.',
    };
}

const REMOVED = JSON.stringify({
  status: 'removed',
  note: 'This earlier result was removed to make room. Read it again, in a smaller part, if it still matters.',
});

/** Long work outgrows one prompt. Give up the oldest tool results first, never the request. */
export function makeRoom(prompt: LLMPrompt, limit: number) {
  let length = promptTextLength(prompt);
  for (const message of prompt.messages) {
    if (length <= limit) return;
    if (typeof message.content === 'string') continue;
    for (const part of message.content) {
      if (length <= limit) return;
      if (
        part.type !== 'tool_result' ||
        typeof part.content !== 'string' ||
        part.content.length <= REMOVED.length
      )
        continue;
      part.content = REMOVED;
      length = promptTextLength(prompt);
    }
  }
}
