import { ChangeBox, Counts } from '@/components/changes/ChangeBox';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { displayName } from '@/domain/changes/changePresentation';
import type { PreparationChange } from './SchemaPreparationFields';
import { settleId, type ValueToSettle } from './valuesToSettle';

/** The values that do not fit the new schema: what is there now, and a box for what it becomes. */
export function SettleValues({
  rows,
  changes,
  failed,
  disabled,
  onSettle,
}: {
  rows: readonly ValueToSettle[];
  changes: readonly PreparationChange[];
  /** The paths whose new value was checked and still does not fit. */
  failed: ReadonlySet<string>;
  disabled: boolean;
  /** Without a change the value waits again. */
  onSettle: (row: ValueToSettle, change?: PreparationChange) => void;
}) {
  const planned = (row: ValueToSettle) => changes.find(({ id }) => id === settleId(row.path));
  const left = rows.filter((row) => !planned(row) || failed.has(row.path)).length;
  return (
    <ChangeBox
      label="Values to settle"
      counts={
        <Counts
          total={rows.length}
          noun="value"
          parts={[!left ? 'All settled' : left < rows.length ? `${left} left` : 'to settle']}
        />
      }
    >
      <ChangeRows label="Values to settle">
        {rows.map((row) => {
          const change = planned(row);
          const crumbs = row.path.split('/').map(displayName);
          const name = crumbs.join(' › ');
          const wrong = failed.has(row.path);
          const write = (text: string) =>
            onSettle(
              row,
              text ? { ...row.change, value: { ...row.change.value, text } } : undefined
            );
          return (
            <ChangeRow
              key={row.path}
              crumbs={crumbs}
              kind={row.kind === 'gone' ? 'removed' : row.kind === 'missing' ? 'added' : 'edited'}
              before={row.before}
              source={
                <span role={wrong ? 'alert' : undefined} data-tone={wrong ? 'error' : undefined}>
                  {row.kind === 'gone' && change ? 'Goes when you save.' : row.reason}
                </span>
              }
              aside={
                row.kind === 'gone' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    aria-label={`${change ? 'Keep' : 'Remove'} ${name}`}
                    onClick={() => onSettle(row, change ? undefined : row.change)}
                  >
                    {change ? 'Undo' : 'Remove value'}
                  </Button>
                ) : undefined
              }
              input={
                row.kind === 'gone' ? undefined : (
                  <NewValue
                    label={`New value for ${name}`}
                    row={row}
                    text={change?.value.text ?? ''}
                    invalid={wrong}
                    disabled={disabled}
                    onChange={write}
                  />
                )
              }
            />
          );
        })}
      </ChangeRows>
    </ChangeBox>
  );
}

function NewValue({
  label,
  row,
  text,
  invalid,
  disabled,
  onChange,
}: {
  label: string;
  row: ValueToSettle;
  text: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (text: string) => void;
}) {
  const { type } = row.change.value;
  const options = type === 'boolean' ? ['true', 'false'] : row.options;
  if (options)
    return (
      <select
        aria-label={label}
        aria-invalid={invalid || undefined}
        className="min-w-40"
        disabled={disabled}
        value={text}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  return (
    <Input
      aria-label={label}
      aria-invalid={invalid || undefined}
      autoComplete="off"
      className="h-9 w-56 max-w-full bg-[var(--surface-card)]"
      disabled={disabled}
      placeholder="New value"
      step="any"
      type={type === 'number' ? 'number' : 'text'}
      value={text}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
