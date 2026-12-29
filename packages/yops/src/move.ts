/** The `move` operation alone, for pages that show moved items without loading the engine. */

import { moveHandler } from './handlers/move';
import { deepClone, tryParsePath } from './paths';
import type { YValue } from './types';

/** The moved document, or null when the engine would refuse this move. */
export function moveInDocument(doc: YValue, from: string, to: string): YValue | null {
  if (!from || !to || !tryParsePath(from).ok || !tryParsePath(to).ok) return null;
  try {
    const result = moveHandler(deepClone(doc), { from, to }, 0);
    return result.error ? null : result.doc;
  } catch {
    return null;
  }
}
