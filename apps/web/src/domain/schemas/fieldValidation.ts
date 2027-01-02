import type { YValue } from '@t3x-dev/yops';
import { normalizeYSchemaObject, validateTree } from '@t3x-dev/yschema';
import { limitNames } from './ruleNames';
import type { SchemaDefinition } from './schemaFieldEditing';

export function fieldConstraintCount(definition: SchemaDefinition) {
  return Object.keys(limitNames).filter((key) => definition[key] !== undefined).length;
}

export function schemaDefinitionError(definition: SchemaDefinition): string | undefined {
  try {
    normalizeYSchemaObject(definition);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : 'Invalid Schema definition.';
  }
}

/** A local one-field probe uses the public validator; context checks stay in Workspace. */
export function testSchemaFieldValue(
  definition: SchemaDefinition,
  required: boolean,
  path: string,
  value: YValue | undefined
) {
  const schema = normalizeYSchemaObject({
    yschema: '0.1',
    name: 'Field value test',
    nodes: { probe: { slots: { value: definition }, requiredSlots: required ? ['value'] : [] } },
  });
  const result = validateTree({ schema, tree: { probe: value === undefined ? {} : { value } } });
  const contextGaps = result.gaps.filter((gap) => gap.code === 'REQUIRED_EVIDENCE_MISSING');
  const issues = [
    ...result.errors,
    ...result.gaps.filter((gap) => gap.code !== 'REQUIRED_EVIDENCE_MISSING'),
  ].map((issue) => ({
    code: issue.code,
    path,
    message: issue.message.replaceAll('probe/value', path),
  }));
  return { passed: issues.length === 0, issues, needsEvidence: contextGaps.length > 0 };
}

/** What is wrong with an own function, or nothing. T3X also runs its examples. */
export function functionProblem(name: string, value: unknown): string | undefined {
  try {
    normalizeYSchemaObject({
      yschema: '0.1',
      name: 'Own function',
      nodes: {},
      functions: { [name]: value },
    });
    return undefined;
  } catch (error) {
    const words = error instanceof Error ? error.message : 'This is not a function.';
    return words.replace(/^INVALID_SCHEMA: (functions\/[^/ ]+\/?)?/, '');
  }
}
