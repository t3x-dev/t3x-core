import type { TransitionProtocolValue as Value, WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { placeOfPath } from '@t3x-dev/yops';
import { useMemo, useState } from 'react';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { composeSlotInput, parseSlotInput } from '@/domain/workspaces/composeObjectEditing';
import type { DraftYValue } from '@/domain/workspaces/draftStructure';
import {
  assertStagedEditsCurrent,
  type StagedManualCard,
  stageDraftOp,
} from '@/domain/workspaces/manualStaging';
import { chatFields } from '@/domain/workspaces/richMessages';

interface FieldInput {
  raw: string;
  before: Value;
  failure?: string;
}

// Selection belongs to the explicit Shell save. The classic autosave queue
// uses the same staged operation without any selection state.
type ShellEdit = StagedManualCard & { selected: boolean };

export function useShellEdits(view: WorkspaceAuthoringView, canEdit: boolean, blocked: boolean) {
  const [items, setItems] = useState<ShellEdit[]>([]);
  const [inputs, setInputs] = useState(new Map<string, FieldInput>());
  const preview = useMemo(() => {
    if (view.current === undefined) return { error: 'No saved content is available.' };
    try {
      return { document: assertStagedEditsCurrent(view.current, items) };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Cannot preview local changes.' };
    }
  }, [items, view.current]);
  const fields = useMemo(() => {
    const values = new Map<string, Value>();
    if (preview.document === undefined) return values;
    const semantic = authoringSemanticContent(preview.document);
    for (const row of chatFields(preview.document).fields) {
      if (
        row.kind === 'tree' ||
        (semantic && (!row.path.startsWith('content/trees/') || !row.path.includes('/slots/')))
      )
        continue;
      values.set(row.path, row.value as Value);
    }
    return values;
  }, [preview.document]);
  function input(path: string, raw?: string) {
    setInputs((previous) => {
      const next = new Map(previous);
      const original = previous.has(path) ? previous.get(path)?.before : fields.get(path);
      if (raw === undefined || original === undefined || raw === composeSlotInput(original))
        next.delete(path);
      else next.set(path, { raw, before: original });
      return next;
    });
  }
  function field(path: string) {
    const entered = inputs.get(path);
    const value = fields.get(path);
    const raw = entered?.raw ?? (value === undefined ? '' : composeSlotInput(value));
    let message: string | undefined;
    let parsed: Value | undefined;
    if (!canEdit) message = 'You need edit access to change this field.';
    else if (blocked) message = 'Resolve the pending draft update before applying this edit.';
    else if (preview.error) message = preview.error;
    else if (value === undefined || (entered && !composeValuesEqual(entered.before, value)))
      message = 'This field changed. Your input is still here. Discard it to load the new value.';
    else if (entered) {
      try {
        parsed = parseSlotInput(value, raw);
      } catch (cause) {
        message = cause instanceof Error ? cause.message : 'Invalid field value.';
      }
    }
    const valid = !message && parsed !== undefined && !composeValuesEqual(parsed, value);
    function apply() {
      if (!valid || parsed === undefined) return false;
      try {
        const { item } = stageDraftOp(preview.document, {
          set: placeOfPath(path),
          to: parsed as DraftYValue,
        });
        if (
          !composeValuesEqual(item.card.before, value) ||
          !composeValuesEqual(item.card.after, parsed)
        )
          throw new Error('Cannot verify the selected field. Your input is unchanged.');
        setItems((current) => [...current, { ...item, selected: true }]);
        input(path);
        return true;
      } catch (cause) {
        const failure = cause instanceof Error ? cause.message : 'Could not apply this edit.';
        // Only this input failed. Other open fields must keep their own feedback.
        if (entered)
          setInputs((previous) => {
            if (previous.get(path) !== entered) return previous;
            return new Map(previous).set(path, { ...entered, failure });
          });
        return false;
      }
    }
    return { raw, value, valid, message: message ?? entered?.failure, apply, dirty: !!entered };
  }
  return {
    view,
    canEdit,
    fields,
    field,
    items,
    setItems,
    inputs,
    setInputs,
    input,
    preview,
    dirty: !!(items.length || inputs.size),
  };
}
export type ShellEdits = ReturnType<typeof useShellEdits>;
