import { StateValueReader } from '@/components/project/StateValueReader';
import { fieldConstraintLabels, fieldPropertyLabels } from '@/domain/schemas/fieldValidation';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import s from './SchemaFieldFacts.module.css';

const inRow = ['slots', 'requiredSlots', 'required', 'type', 'repeated', 'provenanceRequired'];

/** A list of plain values reads as one line. Anything else keeps the reader every value has. */
function Fact({ value }: { value: unknown }) {
  return Array.isArray(value) &&
    value.every((item) => item === null || typeof item !== 'object') ? (
    value.map(String).join(', ')
  ) : (
    <StateValueReader value={value} compact />
  );
}

/**
 * What a section or field says beyond its row, to read. The row already names the type, whether
 * it is required, and the rules in plain words.
 */
export function SchemaFieldFacts({ definition }: { definition: SchemaDefinition }) {
  const { description, ...rest } = definition;
  const facts = Object.entries(description === undefined ? rest : { description, ...rest }).filter(
    ([key, value]) =>
      !inRow.includes(key) &&
      (!(key in fieldConstraintLabels) ||
        key === 'pattern' ||
        (key === 'minLength' && value === 1)) &&
      (key !== 'children' || value === 'any')
  );
  if (!facts.length) return null;
  return (
    <dl className={s.facts}>
      {facts.map(([key, value]) => (
        <div key={key}>
          <dt>{fieldConstraintLabels[key] ?? fieldPropertyLabels[key] ?? key}</dt>
          <dd>
            <Fact value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
