import type { DraftActionActor, DraftYOp } from '@t3x-dev/application';
import type { AnyDB } from '@t3x-dev/storage';
import { z } from 'zod';
import type { ContentProposalGenerationModel } from '../proposal-generation';
import { selectedField } from './activity';
import { assertAssistantContextCurrent } from './context';
import type {
  AssistantCapability,
  AssistantInference,
  PreparedAssistantContext,
} from './contracts';
import type { LinkReading } from './link-tools';
import { AssistantInputError } from './mistakes';
import type { createAssistantSchemaSettingsService } from './schema-settings';
import { type AssistantToolName, requiresProposalAccess } from './tool-policy';

/** Capabilities contain business calls; provider tool definitions are only their adapter. */
export interface AssistantCapabilityInput {
  db: AnyDB;
  signal?: AbortSignal;
  prepared: PreparedAssistantContext;
  actor: DraftActionActor;
  inference: AssistantInference;
  authorize: (capability: 'read' | 'propose') => Promise<void>;
  exactEdit?: { operations: DraftYOp[]; reason?: string; channel: 'manual' | 'mcp' };
  schemaSettings?: ReturnType<typeof createAssistantSchemaSettingsService>;
  confirmedSettingsId?: string;
  proposal?: {
    posture: 'source_only' | 'guided' | 'recommend';
    requestedProvider?: string;
    requestedModel?: string;
    resolveModel?: () => Promise<ContentProposalGenerationModel>;
  };
}

// One pinned context per turn. Read tools can enrich the field history used
// by a later proposal to warn about restoring a superseded value.
export function createToolContext(input: AssistantCapabilityInput) {
  const { prepared } = input;
  const history = new Map(prepared.recentFields);
  const focus = selectedField(prepared);
  /** The stretches of web pages read in this turn. An edit can only be based on one of them. */
  const readings = new Map<string, LinkReading>();
  const guard = () =>
    assertAssistantContextCurrent(input.db, prepared, () => input.authorize('read'));
  const version = {
    workspaceRevision: prepared.workspaceRevision,
    compositionRevision: prepared.compositionRevision,
    manifestDigest: prepared.manifestDigest,
  };

  function capability<T extends z.ZodType>(
    name: AssistantToolName,
    description: string,
    schema: T,
    execute: (input: z.infer<T>, operationId: string) => Promise<unknown>
  ): AssistantCapability {
    return {
      definition: { name, description, input_schema: z.toJSONSchema(schema) },
      execute: async (raw, operationId) => {
        input.signal?.throwIfAborted();
        const parsed = schema.safeParse(raw);
        if (!parsed.success) throw new AssistantInputError(z.prettifyError(parsed.error));
        const args = parsed.data;
        if (requiresProposalAccess(name)) await input.authorize('propose');
        await guard();
        // Authorization can take time. A cancelled turn must not start a new
        // business command or a paid proposal while returning from this read.
        input.signal?.throwIfAborted();
        return execute(args, operationId);
      },
    };
  }
  return { capability, prepared, history, focus, readings, version };
}
export type ToolContext = ReturnType<typeof createToolContext>;
