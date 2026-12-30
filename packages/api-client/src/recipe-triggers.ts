/** The events T3X sends, for recipes and webhooks alike. */
export const RECIPE_TRIGGER_EVENTS = ['merge.completed', 'run.completed', 'run.failed'] as const;

export function isRecipeTriggerAvailable(event: string): boolean {
  return RECIPE_TRIGGER_EVENTS.some((available) => available === event);
}

/** False for a retired step, and for a report that names no Run. */
export function isRecipeStepAvailable(step: {
  action: string;
  config: Record<string, unknown>;
}): boolean {
  if (step.action === 'export_report') return Boolean(step.config.run_id);
  return step.action === 'send_webhook';
}
