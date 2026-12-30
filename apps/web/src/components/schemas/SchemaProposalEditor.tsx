import type { AssistantSchemaSettingsInput } from '@t3x-dev/api-client';
import { schemaFieldTypeLabels } from '@/domain/schemas/fieldWords';
import { editedSettings } from '@/domain/schemas/schemaProposals';
import {
  SchemaChangeSettingsEditor,
  SchemaFieldName,
  SchemaFieldProperties,
  SchemaFieldValidation,
} from './SchemaDefinitionStructure';
import s from './SchemaProposals.module.css';

const types = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'];

/** The inputs of a proposed change. A section or field has the same ones as on the Schema page. */
export function SchemaProposalEditor({
  path,
  value,
  referenceRelations,
  onChange,
  onValidationChange,
  onCancel,
}: {
  path: string;
  value: AssistantSchemaSettingsInput;
  referenceRelations?: Record<string, unknown>;
  onChange: (value: AssistantSchemaSettingsInput) => void;
  onValidationChange: (error?: string) => void;
  onCancel: () => void;
}) {
  const { action, name, definition } = value;
  if (action.endsWith('_relation') || action.endsWith('_rule'))
    return (
      <SchemaChangeSettingsEditor
        value={value}
        referenceRelations={referenceRelations}
        onChange={onChange}
        onValidationChange={onValidationChange}
        onCancel={onCancel}
      />
    );
  const field = action.endsWith('_slot');
  const update = (next: Record<string, unknown>) => onChange(editedSettings(value, name, next));
  return (
    <SchemaFieldValidation onValidationChange={onValidationChange}>
      <div className={s.inputs}>
        {action.startsWith('add_') && (
          <SchemaFieldName
            label={`Name ${path}`}
            name={name}
            names={[name]}
            onChange={(next) => onChange(editedSettings(value, next, definition))}
          />
        )}
        {field && (
          <select
            aria-label={`Type ${path}`}
            value={String(definition.type ?? '')}
            onChange={({ target }) => {
              const { type: _, ...rest } = definition;
              update(target.value ? { ...rest, type: target.value } : rest);
            }}
          >
            <option value="">Any type</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {schemaFieldTypeLabels[type] ?? type}
              </option>
            ))}
          </select>
        )}
        <label>
          <input
            type="checkbox"
            checked={(field ? value.required : definition.required) === true}
            onChange={({ target }) =>
              field
                ? onChange({ ...value, required: target.checked })
                : update({ ...definition, required: target.checked })
            }
          />
          Required
        </label>
      </div>
      <SchemaFieldProperties
        studio
        kind={field ? 'slot' : 'node'}
        path={path}
        value={definition}
        onChange={update}
      />
    </SchemaFieldValidation>
  );
}
