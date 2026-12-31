import { t3xPromptP0Fixtures } from '@t3x-dev/yschema';
import { describe, expect, it } from 'vitest';
import { parsePromptPlaceholders, validatePromptPolicy } from '..';

describe('Prompt placeholders', () => {
  it('parses valid placeholders and reports malformed syntax deterministically', () => {
    expect(parsePromptPlaceholders('Hello {{ user_name }} {{bad-key}} {{open')).toEqual({
      placeholders: [
        {
          key: 'user_name',
          raw: '{{ user_name }}',
          start: 6,
          end: 21,
        },
      ],
      issues: [
        {
          offset: 22,
          raw: '{{bad-key}}',
          message: 'Placeholder {{bad-key}} must contain one snake_case variable key.',
        },
        {
          offset: 34,
          raw: '{{open',
          message: 'Placeholder starting at offset 34 is not valid double-brace syntax.',
        },
      ],
    });
  });
});

describe('validatePromptPolicy', () => {
  it('accepts the complete Prompt fixture', () => {
    expect(
      validatePromptPolicy(
        t3xPromptP0Fixtures.validCandidateTree,
        t3xPromptP0Fixtures.validRelations
      )
    ).toEqual({ valid: true, ready: true, errors: [], gaps: [] });
  });

  it('rejects undeclared variables at the message template path', () => {
    const tree = structuredClone(t3xPromptP0Fixtures.validCandidateTree) as Record<string, unknown>;
    const messages = tree.messages as Record<string, Record<string, unknown>>;
    messages.system_policy.template = `${String(messages.system_policy.template)} {{missing_input}}`;

    const result = validatePromptPolicy(tree, t3xPromptP0Fixtures.validRelations);

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({
      code: 'PROMPT_UNDECLARED_VARIABLE',
      path: 'messages/system_policy/template',
      message: 'Template variable missing_input is not declared.',
      source: 'policy',
      blocking: true,
      details: { variableKey: 'missing_input' },
    });
  });

  it('rejects duplicate message sequence values at a stable path', () => {
    const tree = structuredClone(t3xPromptP0Fixtures.validCandidateTree) as Record<string, unknown>;
    const messages = tree.messages as Record<string, Record<string, unknown>>;
    messages.user_task.sequence = 1;

    const result = validatePromptPolicy(tree, t3xPromptP0Fixtures.validRelations);

    expect(result.errors).toContainEqual({
      code: 'PROMPT_DUPLICATE_MESSAGE_SEQUENCE',
      path: 'messages/user_task/sequence',
      message: 'Message sequence 1 is used by both system_policy and user_task.',
      source: 'policy',
      blocking: true,
      details: { sequence: 1, previous: 'system_policy', current: 'user_task' },
    });
  });

  it('rejects a missing output resource at the referencing field', () => {
    const tree = structuredClone(t3xPromptP0Fixtures.validCandidateTree) as Record<string, unknown>;
    const resources = tree.resources as Record<string, unknown>;
    delete resources.response_schema;

    const result = validatePromptPolicy(tree, t3xPromptP0Fixtures.validRelations);

    expect(result.errors).toContainEqual({
      code: 'PROMPT_OUTPUT_SCHEMA_UNKNOWN',
      path: 'output/schema_resource',
      message: 'Output schema resource response_schema is not declared.',
      source: 'policy',
      blocking: true,
      details: { resourceKey: 'response_schema' },
    });
  });
});
