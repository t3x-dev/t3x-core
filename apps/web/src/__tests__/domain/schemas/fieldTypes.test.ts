import { describe, expect, it } from 'vitest';
import { fieldTypeChoice, fieldTypeGroups, fieldTypeLabel } from '@/domain/schemas/fieldTypes';
import { placeRules, rowTags } from '@/domain/schemas/placeRules';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { editedField } from '../../components/schemas/edited';

const date = { type: 'string', format: 'date', description: 'First day' };

const typed = (definition: object, type: string) =>
  editedField({ ...definition }, { action: 'set_type', type });

describe('named types', () => {
  it('names a text field by its format, and an unknown format stays text', () => {
    expect(fieldTypeLabel(date)).toBe('Date');
    expect(fieldTypeLabel({ type: 'string', format: 'our-code' })).toBe('Text');
    expect(fieldTypeLabel({})).toBe('Any value');
  });
  it('changes the type and keeps everything else', () => {
    expect(fieldTypeChoice(date)).toBe('string:date');
    expect(typed(date, 'string')).toEqual({ type: 'string', description: 'First day' });
    expect(typed({ type: 'number' }, 'string:money')).toEqual({
      type: 'string',
      format: 'money',
    });
    // A format that T3X does not check is a note that someone wrote.
    expect(typed({ type: 'string', format: 'our-code' }, 'number')).toEqual({
      type: 'number',
      format: 'our-code',
    });
    const all = fieldTypeGroups.flatMap(({ types }) => types.map(([value]) => value));
    for (const choice of all) expect(fieldTypeChoice(typed({}, choice))).toBe(choice);
  });
  it('shows one tag for a date, and checks it as one rule', () => {
    const [, row] = schemaFieldRows({
      yschema: '0.1',
      name: 'Trip',
      nodes: { trip: { slots: { start: date }, requiredSlots: ['start'] } },
    });
    expect(rowTags(row)).toEqual({
      tags: [
        { level: 'error', words: 'Date' },
        { level: 'error', words: 'Required' },
      ],
      hidden: [],
      about: 'First day',
    });
    expect(placeRules(row, 'guided').map(({ level, words }) => `${level}: ${words}`)).toEqual([
      'error: Date',
      'error: Required',
      'meaning: First day',
    ]);
  });
});
