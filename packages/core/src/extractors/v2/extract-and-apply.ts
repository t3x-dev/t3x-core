import { type Step, stepsFromOperations, type YOp } from '@t3x-dev/yops';
import type { SemanticContent } from '../../semantic/types';
import { treesToYValue } from '../../t3x-yops/convert';
import { applyYOps } from '../../t3x-yops/engine';
import type { Source } from '../../t3x-yops/source';
import { createExtractionFailure, type ExtractionFailure } from './failures';
import { type ExtractionV2PipelineInput, runExtractionV2Pipeline } from './pipeline';

/** One of the five words, with the words of the source that it comes from. */
export type SourcedStep = Step & { source: Source };

export interface ExtractAndApplyInput extends ExtractionV2PipelineInput {}

export type ExtractAndApplyResult =
  | ({
      ok: true;
      snapshot: SemanticContent;
      /** The edits at the places that pages show. */
      steps: SourcedStep[];
    } & Awaited<ReturnType<typeof runExtractionV2Pipeline>> & { ok: true })
  | {
      ok: false;
      failure: ExtractionFailure;
      turnHashByTag: Record<string, string>;
    };

export async function extractAndApply(input: ExtractAndApplyInput): Promise<ExtractAndApplyResult> {
  const result = await runExtractionV2Pipeline(input);
  if (!result.ok) {
    return result;
  }

  const baseSnapshot: SemanticContent = input.snapshot ?? { trees: [], relations: [] };
  const applied = applyYOps(baseSnapshot, result.compiled.ops);
  if (!applied.ok) {
    return {
      ok: false,
      turnHashByTag: result.turnHashByTag,
      failure: createExtractionFailure(
        'executable_structure',
        applied.error?.message ?? 'Failed to apply compiled YOps'
      ),
    };
  }

  const steps: SourcedStep[] = [];
  let document = treesToYValue(baseSnapshot.trees);
  for (const { source, ...operation } of result.compiled.ops) {
    const written = stepsFromOperations(document, [operation as YOp]);
    if (!written.ok)
      return {
        ok: false,
        turnHashByTag: result.turnHashByTag,
        failure: createExtractionFailure('executable_structure', written.message),
      };
    steps.push(...written.steps.map((step) => ({ ...step, source })));
    document = written.document;
  }

  return {
    ...result,
    ok: true,
    steps,
    snapshot: {
      trees: applied.trees,
      relations: applied.relations,
    },
  };
}
