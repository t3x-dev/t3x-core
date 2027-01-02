import type { AssistantSchemaSettingsInput } from '@t3x-dev/api-client';
import { editPart, type PartAction } from '@t3x-dev/yschema/edit';
import { useState } from 'react';
import { FieldTypeSelect } from '@/components/schemas/FieldTypeSelect';
import { editedSettings } from '@/domain/schemas/schemaProposals';
import {
  SchemaChangeSettingsEditor,
  SchemaFieldName,
  SchemaFieldProperties,
  SchemaFieldValidation,
} from './SchemaDefinitionStructure';
import s from './SchemaProposals.module.css';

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
  const [refusal, setRefusal] = useState<string>();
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
  const act = (action: PartAction) => {
    const next = editPart(field ? 'slot' : 'node', definition, action);
    setRefusal(next.ok ? undefined : next.reason);
    if (next.ok) onChange(editedSettings(value, name, next.definition));
  };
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
          <FieldTypeSelect
            path={path}
            definition={definition}
            onChange={(type) => act({ action: 'set_type', type })}
          />
        )}
        <label>
          <input
            type="checkbox"
            checked={(field ? value.required : definition.required) === true}
            onChange={({ target }) =>
              field
                ? onChange({ ...value, required: target.checked })
                : act({ action: 'set_rule', rule: 'required', value: target.checked })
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
        onAction={act}
      />
      {refusal && <p role="alert">{refusal}</p>}
    </SchemaFieldValidation>
  );
}
