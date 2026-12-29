'use client';

import { Eye, EyeOff } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { RepositoryProjectPicker } from '@/components/project/RepositoryProjectPicker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTerminology } from '@/hooks/shared/useTerminology';
import type { CreateWebhookInput, UpdateWebhookInput, WebhookData } from '@/types/api';
import styles from './RecipeForm.module.css';

const EVENTS = [
  'commit.created',
  'merge.completed',
  'leaf.created',
  'leaf.generated',
  'run.completed',
  'run.failed',
];
const FIRST_EVENTS = ['commit.created', 'merge.completed'];

interface WebhookFormProps {
  /** The webhook to change, or null for a new one. */
  webhook: WebhookData | null;
  onSubmit: (data: CreateWebhookInput | UpdateWebhookInput) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
  error?: string | null;
  /** Leave out when the project is already known. */
  projectSelection?: {
    value: string;
    onChange: (id: string) => void;
    /** Only a server without accounts can listen to every project at once. */
    required: boolean;
  };
}

export function WebhookForm({
  webhook,
  onSubmit,
  onCancel,
  loading = false,
  error,
  projectSelection,
}: WebhookFormProps) {
  const { t } = useTerminology();
  const [url, setUrl] = useState(webhook?.url ?? '');
  const [events, setEvents] = useState<string[]>(webhook?.events ?? FIRST_EVENTS);
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const address = url.trim();
  const badUrl = address !== '' && !URL.canParse(address);
  const valid =
    address !== '' &&
    !badUrl &&
    events.length > 0 &&
    (!projectSelection?.required || projectSelection.value !== '');
  const eventName = (event: string) =>
    EVENTS.includes(event) ? t(event.replace('.', '_') as Parameters<typeof t>[0]) : event;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && !loading) void onSubmit({ url: address, events, secret: secret || undefined });
  }

  return (
    <form onSubmit={submit} className={styles.drawerForm}>
      <div className={styles.drawerBody}>
        {projectSelection && (
          <div className={styles.field}>
            <RepositoryProjectPicker
              id="webhook-project"
              label={projectSelection.required ? 'Target project' : 'Target project (optional)'}
              selectClassName={styles.projectSelect}
              value={projectSelection.value}
              onChange={projectSelection.onChange}
              disabled={loading}
              editableOnly
            />
          </div>
        )}
        <div className={styles.field}>
          <Label htmlFor="webhook-url">Endpoint URL</Label>
          <Input
            id="webhook-url"
            type="url"
            placeholder="https://example.com/webhook"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            required
            disabled={loading}
            aria-describedby={badUrl ? 'webhook-url-error' : undefined}
          />
          {badUrl && (
            <p id="webhook-url-error" className={styles.problem}>
              Enter a full address, such as https://example.com/webhook.
            </p>
          )}
        </div>
        <fieldset className={styles.field}>
          <legend>Events</legend>
          {[...new Set([...EVENTS, ...events])].map((event) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: Checkbox renders <input> inside label
            <label key={event} className={styles.option}>
              <Checkbox
                checked={events.includes(event)}
                onCheckedChange={() =>
                  setEvents(
                    events.includes(event)
                      ? events.filter((other) => other !== event)
                      : [...events, event]
                  )
                }
                disabled={loading}
              />
              {eventName(event)}
            </label>
          ))}
          {events.length === 0 && <p className={styles.problem}>Choose at least one event.</p>}
        </fieldset>
        <div className={styles.field}>
          <Label htmlFor="webhook-secret">Secret (optional)</Label>
          <div className={styles.inputWrap}>
            <Input
              id="webhook-secret"
              type={showSecret ? 'text' : 'password'}
              placeholder={webhook ? 'Not changed' : ''}
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
              disabled={loading}
            />
            <button
              type="button"
              aria-label={showSecret ? 'Hide secret' : 'Show secret'}
              className={styles.clearButton}
              onClick={() => setShowSecret(!showSecret)}
            >
              {showSecret ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className={styles.problem}>
            {error}
          </p>
        )}
      </div>
      <div className={styles.drawerActions}>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
        <Button type="submit" disabled={!valid || loading}>
          {webhook ? 'Save webhook' : 'Create webhook'}
        </Button>
      </div>
    </form>
  );
}
