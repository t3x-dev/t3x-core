'use client';

import { isRecipeStepAvailable, RECIPE_TRIGGER_EVENTS } from '@t3x-dev/api-client';
import { ArrowRight, CircleAlert, FileOutput, GitMerge, Loader2, Webhook, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { RepositoryProjectPicker } from '@/components/project/RepositoryProjectPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import palette from '@/styles/management-palette.module.css';
import type {
  CreateRecipeInput,
  Recipe,
  RecipeStep,
  RecipeTrigger,
  UpdateRecipeInput,
} from '@/types/api';
import styles from './RecipeForm.module.css';

const TRIGGER_OPTIONS = {
  'merge.completed': {
    label: 'Merge completed',
    description: 'When a pull request is merged',
  },
  'run.completed': { label: 'Run completed', description: 'When a run finishes' },
  'run.failed': { label: 'Run failed', description: 'When a run ends with a failure' },
} satisfies Record<(typeof RECIPE_TRIGGER_EVENTS)[number], { label: string; description: string }>;

const ACTION_LABELS: Record<RecipeStep['action'], string> = {
  send_webhook: 'Send webhook',
  run_eval: 'Run evaluation',
  export_report: 'Export report',
};

interface RecipeFormProps {
  recipe: Recipe | null;
  onSubmit: (data: CreateRecipeInput | UpdateRecipeInput) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
  projectName?: string;
  projectSelection?: {
    value: string;
    onChange: (id: string, label: string) => void;
  };
  error?: string | null;
}

export function RecipeForm({
  recipe,
  onSubmit,
  onCancel,
  loading = false,
  projectName = 'Current project',
  projectSelection,
  error,
}: RecipeFormProps) {
  const isEdit = recipe !== null;

  const [name, setName] = useState(recipe?.name ?? '');
  const [triggerEvent, setTriggerEvent] = useState(
    recipe?.trigger?.event ?? RECIPE_TRIGGER_EVENTS[0]
  );
  const [enabled, setEnabled] = useState(recipe?.enabled ?? true);
  const [steps, setSteps] = useState<RecipeStep[]>(
    recipe?.steps ?? [{ action: 'send_webhook', config: {} }]
  );

  useEffect(() => {
    setName(recipe?.name ?? '');
    setTriggerEvent(recipe?.trigger?.event ?? RECIPE_TRIGGER_EVENTS[0]);
    setEnabled(recipe?.enabled ?? true);
    setSteps(recipe?.steps ?? [{ action: 'send_webhook', config: {} }]);
  }, [recipe]);

  const updateStepAction = useCallback((index: number, action: RecipeStep['action']) => {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, action } : s)));
  }, []);

  const webhookDestinations = steps.map((step) => {
    const url = typeof step.config.url === 'string' ? URL.parse(step.config.url) : null;
    return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.host : null;
  });
  const isValid =
    name.trim() !== '' &&
    triggerEvent !== '' &&
    (!projectSelection || Boolean(projectSelection.value)) &&
    steps.length > 0 &&
    steps.every(
      (step, index) =>
        isRecipeStepAvailable(step) &&
        (step.action !== 'send_webhook' || webhookDestinations[index])
    );

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!isValid || loading) return;

      const trigger: RecipeTrigger = { event: triggerEvent };

      if (isEdit) {
        const data: UpdateRecipeInput = {
          name: name || undefined,
          trigger:
            triggerEvent === recipe.trigger.event
              ? undefined
              : { ...recipe.trigger, event: triggerEvent },
          steps: steps.length > 0 ? steps : undefined,
          enabled,
        };
        await onSubmit(data);
      } else {
        const data: CreateRecipeInput = {
          name,
          trigger,
          steps,
          enabled,
        };
        await onSubmit(data);
      }
    },
    [isEdit, isValid, loading, name, recipe, triggerEvent, steps, enabled, onSubmit]
  );

  const availableEvent = RECIPE_TRIGGER_EVENTS.find((event) => event === triggerEvent);
  const triggerLabel = availableEvent ? TRIGGER_OPTIONS[availableEvent].label : triggerEvent;
  const triggerDescription = availableEvent
    ? TRIGGER_OPTIONS[availableEvent].description
    : 'Unavailable. Choose a supported event to run this recipe.';
  const primaryStep = steps[0] ?? { action: 'send_webhook' as const, config: {} };
  const actionLabel = ACTION_LABELS[primaryStep.action] ?? primaryStep.action;
  const TriggerIcon = triggerEvent === 'merge.completed' ? GitMerge : CircleAlert;
  const ActionIcon = primaryStep.action === 'send_webhook' ? Webhook : FileOutput;

  return (
    <form onSubmit={handleSubmit} className={styles.drawerForm}>
      <div className={styles.drawerBody}>
        <div className={styles.field}>
          {projectSelection ? (
            <RepositoryProjectPicker
              id="recipe-target-project"
              label="Target project"
              selectClassName={styles.projectSelect}
              value={projectSelection.value}
              onChange={projectSelection.onChange}
              disabled={loading}
              editableOnly
            />
          ) : (
            <>
              <Label htmlFor="recipe-target-project">Target project</Label>
              <Input id="recipe-target-project" value={projectName} readOnly tabIndex={-1} />
            </>
          )}
        </div>
        <div className={styles.field}>
          <Label htmlFor="recipe-name">Name</Label>
          <div className={styles.inputWrap}>
            <Input
              id="recipe-name"
              type="text"
              placeholder="Name this recipe"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              disabled={loading}
              maxLength={200}
            />
            {name ? (
              <button
                type="button"
                aria-label="Clear recipe name"
                className={styles.clearButton}
                onClick={() => setName('')}
              >
                <X aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className={styles.field}>
          <Label>When event</Label>
          <Select value={triggerEvent} onValueChange={setTriggerEvent} disabled={loading}>
            <SelectTrigger className={styles.choiceTrigger} aria-label="When event">
              <TriggerIcon aria-hidden="true" />
              <span className={styles.choiceCopy}>
                <strong>{triggerLabel}</strong>
                <small>{availableEvent ? triggerDescription : 'Trigger unavailable'}</small>
              </span>
            </SelectTrigger>
            <SelectContent className={palette.scope}>
              {RECIPE_TRIGGER_EVENTS.map((event) => (
                <SelectItem key={event} value={event}>
                  {TRIGGER_OPTIONS[event].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!availableEvent && <p className={styles.fieldHint}>{triggerDescription}</p>}
        </div>

        {steps.map(
          (step, index) =>
            !isRecipeStepAvailable(step) && (
              // biome-ignore lint/suspicious/noArrayIndexKey: the drawer edits a fixed sequence of steps.
              <div className={styles.field} key={`retired-${index}`}>
                <p className={styles.problem}>
                  {ACTION_LABELS[step.action] ?? step.action} is no longer available.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateStepAction(index, 'send_webhook')}
                  disabled={loading}
                >
                  Send a webhook instead
                </Button>
              </div>
            )
        )}

        {steps.map(
          (step, index) =>
            step.action === 'send_webhook' && (
              // biome-ignore lint/suspicious/noArrayIndexKey: the drawer edits a fixed sequence of steps.
              <div className={styles.field} key={`webhook-${index}`}>
                <Label htmlFor={`recipe-webhook-url-${index}`}>
                  {steps.length === 1 ? 'Webhook URL' : `Webhook URL for step ${index + 1}`}
                </Label>
                <Input
                  id={`recipe-webhook-url-${index}`}
                  type="url"
                  value={typeof step.config.url === 'string' ? step.config.url : ''}
                  onChange={(event) =>
                    setSteps((previous) =>
                      previous.map((step, position) =>
                        position === index
                          ? { ...step, config: { ...step.config, url: event.target.value } }
                          : step
                      )
                    )
                  }
                  placeholder="https://example.com/webhook"
                  required
                  disabled={loading}
                />
                <p className={styles.fieldHint}>
                  Use an HTTP or HTTPS URL. This step sends to this URL independently of project
                  Webhook subscriptions.
                </p>
              </div>
            )
        )}

        <div className={styles.enabledRow}>
          <Label htmlFor="recipe-enabled">Enabled</Label>
          <div>
            <Switch
              id="recipe-enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
              disabled={loading}
              aria-label="Enable this recipe"
            />
            <span>Enable this recipe</span>
          </div>
        </div>

        <div className={styles.preview}>
          <span className={styles.previewTitle}>Recipe preview</span>
          <div className={styles.previewFlow}>
            <div>
              <TriggerIcon aria-hidden="true" />
              <span>{triggerLabel}</span>
            </div>
            <ArrowRight aria-hidden="true" className={styles.previewArrow} />
            <div>
              <ActionIcon aria-hidden="true" />
              <span>{actionLabel}</span>
            </div>
          </div>
          {steps.map(
            (step, index) =>
              step.action === 'send_webhook' && (
                // biome-ignore lint/suspicious/noArrayIndexKey: the preview follows the drawer's fixed step order.
                <p className={styles.fieldHint} key={`destination-${index}`}>
                  {steps.length === 1 ? 'Destination host' : `Step ${index + 1} destination host`}
                  {' · '}
                  {webhookDestinations[index] ?? 'Enter a valid Webhook URL'}
                </p>
              )
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-[var(--status-error)]">
            {error}
          </p>
        )}
      </div>

      <div className={styles.drawerActions}>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
        <Button type="submit" disabled={!isValid || loading}>
          {loading ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
          {isEdit ? 'Save recipe' : 'Create recipe'}
        </Button>
      </div>
    </form>
  );
}
