import { fieldTypeChoice, fieldTypeGroups, withFieldType } from '@/domain/schemas/fieldTypes';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';

/** What a field holds: a basic type, or a named one such as a date. */
export function FieldTypeSelect({
  path,
  definition,
  onChange,
}: {
  path: string;
  definition: SchemaDefinition;
  onChange: (next: SchemaDefinition) => void;
}) {
  return (
    <select
      aria-label={`Type ${path}`}
      value={fieldTypeChoice(definition)}
      onChange={({ target }) => onChange(withFieldType(definition, target.value))}
    >
      <option value="">Any type</option>
      {fieldTypeGroups.map(({ label, types }) => (
        <optgroup key={label} label={label}>
          {types.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
