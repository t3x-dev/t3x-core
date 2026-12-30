import { Button } from '@/components/ui/button';

/**
 * The one way from reading an opened row to its inputs, and back. It stays the same button, so
 * the keyboard keeps its place.
 */
export function EditButton({
  what,
  editing,
  disabled,
  onChange,
}: {
  /** The full name of the row, for screen readers. */
  what: string;
  editing: boolean;
  disabled?: boolean;
  onChange: (editing: boolean) => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={editing ? 'default' : 'canvas-outline'}
      aria-label={`${editing ? 'Done editing' : 'Edit'} ${what}`}
      disabled={disabled}
      onClick={() => onChange(!editing)}
    >
      {editing ? 'Done' : 'Edit'}
    </Button>
  );
}
