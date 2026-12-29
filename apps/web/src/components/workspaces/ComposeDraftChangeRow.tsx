import type { LucideIcon } from 'lucide-react';
import { ArrowRight, Pencil } from 'lucide-react';
import { useId } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  composeNodeContent,
  composeNodeTitle,
  composePathLabel,
  humanizeComposeIdentifier,
} from '@/domain/composePresentation';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { isComposeObject } from '@/domain/workspaces/composeObjectChanges';
import type { WorkspaceYOpsDraftOperation } from '@/types/workspaces';
import styles from './ComposeDraftChanges.module.css';
import { isSimpleDraftValue } from './ComposeDraftValueEditor';
import { ComposeObjectFieldSummary } from './ComposeObjectFieldSummary';
import { ChangeMarker } from './changeMarkers';

function valueLabel(value: unknown) {
  if (value === undefined) return 'Not present';
  if (typeof value === 'string') return value || 'Empty text';
  return composeNodeContent(value) ?? composeNodeTitle(value) ?? JSON.stringify(value);
}

export function ComposeDraftChangeRow({
  operation,
  Icon,
  selected,
  onSelect,
  onEdit,
}: {
  operation: WorkspaceYOpsDraftOperation;
  Icon: LucideIcon;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
}) {
  const descriptionId = useId();
  const before = operation.beforeValue;
  const after = operation.afterValue;
  const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'modified';
  const slot = operation.path.split('/slots/')[1];
  const title = slot
    ? humanizeComposeIdentifier(slot)
    : (composeNodeTitle(after) ?? composeNodeTitle(before) ?? composePathLabel(operation.path));
  const beforeText = isComposeObject(before) ? 'Object' : valueLabel(before);
  const afterText = isComposeObject(after) ? 'Object' : valueLabel(after);
  const displayPath = authoringSemanticPath(operation.path) ?? operation.path;
  const canEdit = Boolean(operation.path) && after !== undefined && isSimpleDraftValue(after);
  const object = isComposeObject(before) || isComposeObject(after);
  const disabledReason = !operation.path
    ? 'This value has no field path available for editing.'
    : after === undefined
      ? 'This value is no longer present in the current Draft.'
      : 'Objects and arrays cannot be edited here. Select a text, number, or boolean field, or use Ask AI.';

  return (
    <li className={styles.row} data-selected={selected}>
      <div className={styles.line}>
        <button
          aria-describedby={`${descriptionId}-kind ${descriptionId}`}
          className={styles.select}
          type="button"
          aria-label={`Inspect ${title}: ${operation.path}`}
          aria-pressed={selected}
          onClick={onSelect}
        >
          <small className={styles.kind} data-kind={kind} id={`${descriptionId}-kind`}>
            <ChangeMarker kind={kind} />
          </small>
          <span className={styles.heading}>
            <span className={styles.title}>
              <Icon aria-hidden="true" />
              <strong title={title}>{title}</strong>
            </span>
            <code title={operation.path}>{displayPath}</code>
          </span>
          <span className="sr-only" id={descriptionId}>
            {beforeText} to {afterText}
          </span>
          <span className={styles.values}>
            <span className={styles.before} data-absent={before === undefined}>
              {beforeText}
            </span>
            <ArrowRight aria-hidden="true" />
            <span className={styles.after} data-absent={after === undefined}>
              {afterText}
            </span>
          </span>
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className={styles.editTrigger}
              tabIndex={canEdit ? undefined : 0}
              title={canEdit ? undefined : disabledReason}
            >
              <button
                className={styles.edit}
                type="button"
                disabled={!canEdit}
                onClick={onEdit}
                aria-label={`Edit ${title}`}
              >
                <Pencil aria-hidden="true" /> Edit
              </button>
            </span>
          </TooltipTrigger>
          {!canEdit ? (
            <TooltipContent side="top" sideOffset={6} className="max-w-72">
              {disabledReason}
            </TooltipContent>
          ) : null}
        </Tooltip>
      </div>
      {object && (
        <details className={styles.fields}>
          <summary>Changed fields</summary>
          <ComposeObjectFieldSummary operation={operation} format={valueLabel} />
        </details>
      )}
    </li>
  );
}
