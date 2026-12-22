import type { StructuredDiffChange, StructuredDiffKind } from '@/domain/diff/structuredStateDiff';

export interface ChangePreviewField {
  after: string;
  before: string;
  id: string;
  key: string;
  kind: StructuredDiffKind;
}

export interface InlineDiffPart {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

const INLINE_DIFF_LIMIT = 250_000;

/** Character diff for a changed field. Long values stay plain so the preview stays cheap. */
export function inlineTextDiff(before: string, after: string): InlineDiffPart[] | null {
  if (before.length * after.length > INLINE_DIFF_LIMIT) return null;
  if (before === after) return [{ kind: 'same', text: before }];
  if (!before) return [{ kind: 'added', text: after }];
  if (!after) return [{ kind: 'removed', text: before }];
  const left = Array.from(before);
  const right = Array.from(after);
  const scores = Array.from({ length: left.length + 1 }, () =>
    new Array<number>(right.length + 1).fill(0)
  );
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      scores[i][j] =
        left[i] === right[j]
          ? scores[i + 1][j + 1] + 1
          : Math.max(scores[i + 1][j], scores[i][j + 1]);
    }
  }
  const parts: InlineDiffPart[] = [];
  const push = (kind: InlineDiffPart['kind'], text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      push('same', left[i]);
      i += 1;
      j += 1;
    } else if (scores[i + 1][j] >= scores[i][j + 1]) {
      push('removed', left[i]);
      i += 1;
    } else {
      push('added', right[j]);
      j += 1;
    }
  }
  if (i < left.length) push('removed', left.slice(i).join(''));
  if (j < right.length) push('added', right.slice(j).join(''));
  // Avoid turning incidental letters into misleading islands of unchanged text.
  const common = scores[0][0];
  if (
    common * 4 < Math.max(left.length, right.length) &&
    common < Math.min(left.length, right.length)
  ) {
    return [
      { kind: 'removed', text: before },
      { kind: 'added', text: after },
    ];
  }
  return parts;
}

export interface ChangePreviewNode {
  fields: ChangePreviewField[];
  kind: StructuredDiffKind | 'changed';
  path: string;
}

/** Group a flat field diff by its parent node so the preview can show one card per node. */
export function groupChangePreview(changes: readonly StructuredDiffChange[]): ChangePreviewNode[] {
  const groups = new Map<string, ChangePreviewField[]>();
  for (const change of changes) {
    const parts = change.path.split('/').filter(Boolean);
    const fieldKey = parts.length > 1 ? (parts.at(-1) ?? change.path) : change.path;
    const nodePath = parts.length > 1 ? parts.slice(0, -1).join('/') : change.path;
    const fields = groups.get(nodePath) ?? [];
    fields.push({
      after: change.afterValue,
      before: change.beforeValue,
      id: change.id,
      key: fieldKey === '-' ? 'list item' : fieldKey,
      kind: change.kind,
    });
    groups.set(nodePath, fields);
  }
  return [...groups.entries()].map(([path, fields]) => {
    const kinds = new Set(fields.map((field) => field.kind));
    const only = kinds.size === 1 ? [...kinds][0] : undefined;
    return { fields, kind: only ?? 'changed', path };
  });
}
