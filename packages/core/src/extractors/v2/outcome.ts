/**
 * Canonical extraction outcome shared by Workspace proposal adapters.
 *
 * Three outcomes — `ok | partial | failed` — sharing one `ExtractionFailureCode`
 * vocabulary. `partial` exists because the v2 pipeline can salvage a usable
 * subset after exhausting reask budget on a compile failure (see
 * `pipeline.ts` salvage branch). Today that path returns `{ ok: true, ... }`
 * with a marker warning string; this envelope lifts the partial-success
 * signal into a first-class discriminator so clients no longer have to
 * sniff warning text or invent a parallel "degraded" notion.
 *
 * Warnings are orthogonal to outcome kind: `ok` may carry warnings (style
 * cap, mode override, advisory), `partial` always does. Only `partial`
 * promises a salvage explanation in `reason`.
 *
 * `runExtractionV2Pipeline`'s internal `ok|failure` shape is intentionally
 * unchanged — this lives one layer above as an adapter target.
 */

/**
 * A draft item that the pipeline dropped during salvage. Populated when
 * salvage tracks per-item drops; until then the array may be empty even
 * for `partial` outcomes (the warning text is the human-readable record).
 */
export interface DroppedExtractionItem {
  /** Draft item id from `ExtractionDraftItem.id`. */
  item_id: string;
  /** Short reason — typically the underlying compile failure message. */
  reason: string;
}

/**
 * A non-fatal advisory the pipeline emits alongside ops. Examples:
 * - "Capped by style: dropping 3 of 9 items"
 * - "Mode coerced from incremental to bootstrap (no baseline)"
 * - Compiler-level advisories from `compileExtractionDraft`.
 */
export interface ExtractionWarning {
  message: string;
}
