/**
 * L3 — typed errors for the conversations aggregate (v2 §2.4 contract).
 *
 * Source policy: NONE for the conversation envelope itself. Per-turn
 * provenance lives on individual turn records (turn_hash chain), not
 * here. Conversation-context binding (`updateConversationContext`) is
 * a separate cross-aggregate flow handled by hooks/useRetuneSession
 * (infra direct, since no commands/context/ module exists yet).
 */

import { CommandError } from '../CommandError';

export class ConversationPersistenceError extends CommandError {
  constructor(message: string, cause?: unknown) {
    super('conversation_persistence', message, cause);
    this.name = 'ConversationPersistenceError';
  }
}
