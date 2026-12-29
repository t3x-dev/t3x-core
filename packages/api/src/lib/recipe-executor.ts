/**
 * Recipe Executor
 *
 * Executes a recipe's steps sequentially.
 * Fire-and-forget — errors are logged but don't propagate.
 */

import { type AnyDB, getRun, updateRun } from '@t3x-dev/storage';

interface RecipeStep {
  action: 'send_webhook' | 'run_eval' | 'export_report' | 'auto_commit_draft';
  config: Record<string, unknown>;
}

interface Recipe {
  id: string;
  name: string;
  steps: RecipeStep[];
}

interface ExecutionContext {
  projectId: string;
  event: string;
  payload: Record<string, unknown>;
}

interface StepResult {
  action: string;
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

interface RecipeDeps {
  webhookDispatch?: (url: string, payload: unknown) => Promise<void>;
  db?: AnyDB;
}

/**
 * Execute a recipe's steps sequentially.
 * Fire-and-forget — errors are logged but don't propagate.
 */
export async function executeRecipe(
  recipe: Recipe,
  context: ExecutionContext,
  deps: RecipeDeps
): Promise<StepResult[]> {
  const results: StepResult[] = [];

  for (const step of recipe.steps) {
    try {
      switch (step.action) {
        case 'send_webhook': {
          const url = step.config.url as string;
          if (!url) {
            results.push({ action: step.action, success: false, error: 'Missing webhook URL' });
            break;
          }
          if (deps.webhookDispatch) {
            await deps.webhookDispatch(url, {
              recipe_id: recipe.id,
              recipe_name: recipe.name,
              event: context.event,
              project_id: context.projectId,
              ...context.payload,
            });
          }
          results.push({ action: step.action, success: true });
          break;
        }
        case 'run_eval': {
          results.push({
            action: step.action,
            success: false,
            error: 'run_eval is retired; start a Run from the project instead',
          });
          break;
        }
        case 'export_report': {
          const runId = step.config.run_id;
          if (typeof runId !== 'string' || !runId) {
            results.push({
              action: step.action,
              success: false,
              error: 'Missing run_id in step config',
            });
            break;
          }
          const run = deps.db && (await getRun(deps.db, runId));
          // A recipe acts for its own project only, whatever Run id it names.
          if (!deps.db || !run || run.projectId !== context.projectId) {
            results.push({
              action: step.action,
              success: false,
              error: `Run not found in this project: ${runId}`,
            });
            break;
          }
          const exportedAt = new Date().toISOString();
          await updateRun(deps.db, runId, {
            description: run.description || `Exported by recipe "${recipe.name}" at ${exportedAt}`,
            tags: [...new Set([...(run.tags ?? []), `recipe:${recipe.id}`, 'exported'])],
          });
          results.push({
            action: step.action,
            success: true,
            data: {
              report: {
                run_id: runId,
                project_id: context.projectId,
                status: run.status,
                exported_at: exportedAt,
                recipe_id: recipe.id,
                recipe_name: recipe.name,
              },
            },
          });
          break;
        }
        case 'auto_commit_draft': {
          results.push({
            action: step.action,
            success: false,
            error:
              'auto_commit_draft is retired; create, review, decide, and commit a Transition instead',
          });
          break;
        }
        default:
          results.push({ action: step.action, success: false, error: 'Unknown action' });
      }
    } catch (err) {
      results.push({
        action: step.action,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return results;
}
