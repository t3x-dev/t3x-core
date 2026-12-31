import { Pencil } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { formatUserFacingError } from '@/domain/format/errors';
import styles from './PullRequestTitle.module.css';

/** The title, and the place to change it together with the description. */
export function PullRequestTitle({
  title,
  description,
  onSave,
  children,
}: {
  title: string;
  description: string;
  /** Missing for people who may only read. */
  onSave?: (words: { title: string; description: string }) => Promise<void>;
  /** The status beside the title. */
  children?: ReactNode;
}) {
  const [words, setWords] = useState<{ title: string; description: string }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  if (!words || !onSave)
    return (
      <>
        <h1>{title}</h1>
        {children}
        {onSave && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Edit title and description"
            onClick={() => {
              setError(undefined);
              setWords({ title, description });
            }}
          >
            <Pencil aria-hidden="true" size={14} />
            Edit
          </Button>
        )}
      </>
    );
  const name = words.title.trim();
  const same = name === title && words.description === description;
  return (
    <form
      aria-label="Edit pull request"
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!name || saving) return;
        if (same) return setWords(undefined);
        setSaving(true);
        setError(undefined);
        onSave({ title: name, description: words.description })
          .then(() => setWords(undefined))
          .catch((cause) => setError(formatUserFacingError(cause, 'Your words were not saved.')))
          .finally(() => setSaving(false));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && same && !saving) setWords(undefined);
      }}
    >
      <label>
        <span>Title</span>
        <Input
          autoFocus
          disabled={saving}
          maxLength={300}
          value={words.title}
          onChange={(event) => setWords({ ...words, title: event.target.value })}
        />
      </label>
      <label>
        <span>Description</span>
        <Textarea
          disabled={saving}
          rows={4}
          value={words.description}
          onChange={(event) => setWords({ ...words, description: event.target.value })}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button type="button" variant="ghost" disabled={saving} onClick={() => setWords(undefined)}>
          Cancel
        </Button>
        <Button type="submit" variant="outline" disabled={!name || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
