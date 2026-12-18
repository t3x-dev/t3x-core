import {
  type WorkspaceAssistantEvent,
  type WorkspaceClarification,
  WorkspaceClarificationSchema,
} from '@t3x-dev/api-client';

export interface WorkspaceAssistantActivity {
  turnId: string;
  phase: 'saving' | 'reading' | 'generating' | 'responding' | 'complete' | 'error';
  operations: Array<{
    id: string;
    name: string;
    status: 'started' | 'completed';
    transitionId?: string;
    resultStatus?: string;
    resultMessage?: string;
    question?: WorkspaceClarification;
    warnings?: string[];
    previewOnly?: boolean;
    schema?: { conversationId?: string };
  }>;
}

export type OperationEvent = Extract<WorkspaceAssistantEvent, { type: 'operation' }>;
type ActivityEntry = WorkspaceAssistantActivity['operations'][number];

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// A receipt that names a different operation is never a result for this one.
// Apply the same check to the live activity and to rehydrated history.
export function operationResult(event: Record<string, unknown>) {
  const result = record(event.result);
  if (result?.operationId !== undefined && result.operationId !== event.operationId) return;
  return result;
}

export function operationWarnings(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((warning): warning is string => typeof warning === 'string' && !!warning.trim())
        .slice(-8)
        .map((warning) => warning.slice(0, 600))
    : [];
}

function projectOperation(event: OperationEvent): ActivityEntry {
  const { operationId: id, name, status } = event;
  const entry: ActivityEntry = { id, name, status };
  if (status === 'started') return entry;
  const result = operationResult(event);
  if (!result) return entry;
  if (typeof result.status === 'string') entry.resultStatus = result.status;
  if (typeof result.message === 'string') entry.resultMessage = result.message;
  const warnings = operationWarnings(result.warnings);
  if (warnings.length) entry.warnings = warnings;
  if (name === 'askClarification')
    entry.question = WorkspaceClarificationSchema.safeParse(result.question).data;
  if (name === 'showSchemaChangeCard' || result.kind === 'schema') {
    const conversationId = record(result.settings)?.conversationId;
    entry.schema = typeof conversationId === 'string' ? { conversationId } : {};
  } else if (
    name === 'requestProposal' &&
    (result.kind === 'content' || result.kind === undefined) &&
    (result.status === 'candidate' || result.status === undefined) &&
    typeof result.transitionId === 'string' &&
    result.transitionId.trim() &&
    (result.previewOnly === undefined || typeof result.previewOnly === 'boolean')
  ) {
    // Older Compose replies can omit kind and status. Shell reads its typed
    // block separately and checks the persisted receipt before offering Apply.
    entry.transitionId = result.transitionId;
    entry.previewOnly = result.previewOnly === true;
  }
  return entry;
}

// An operation can start once and complete once. Some older streams only
// included completion. Keep the row in its original position either way.
export function advanceOperation(
  activity: WorkspaceAssistantActivity,
  event: OperationEvent,
  hasText: boolean
) {
  const previous = activity.operations.find((op) => op.id === event.operationId);
  if (previous && previous.name !== event.name)
    throw new Error('Assistant operation changed identity.');
  if (previous?.status === 'completed' || previous?.status === event.status) return;
  const entry = projectOperation(event);
  const operations = previous
    ? activity.operations.map((op) => (op === previous ? entry : op))
    : [...activity.operations, entry];
  const phase: WorkspaceAssistantActivity['phase'] =
    entry.status === 'started'
      ? entry.name === 'requestProposal'
        ? 'generating'
        : 'reading'
      : hasText
        ? 'responding'
        : 'generating';
  return { entry, activity: { ...activity, operations, phase } };
}
