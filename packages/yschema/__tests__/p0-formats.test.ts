import { describe, expect, it } from 'vitest';
import { normalizeYSchemaObject, SCHEMA_FORMATS, schemaFormat, validateTree } from '../src/index';

const cases: Record<string, { fits?: string[]; not: string[] }> = {
  date: {
    fits: ['2028-02-29', '2000-02-29'],
    not: ['2027-02-29', '1900-02-29', '2027-13-01', '2027-4-1', '10/04/2027', ''],
  },
  'date-time': {
    fits: ['2027-04-10T09:30:00Z', '2027-04-10T09:30:00.25-05:30'],
    not: ['2027-04-10', '2027-04-10 09:30:00Z', '2027-04-10T09:30:00', '2027-02-30T09:30:00Z'],
  },
  time: { fits: ['09:30:00Z'], not: ['15:00:00', '25:00:00Z'] },
  'time-local': { fits: ['00:00:00'], not: ['15:00', '24:00:00', '15:00:00Z'] },
  yearmonth: { not: ['2027-13', '2027', '2027-04-10'] },
  duration: {
    fits: ['P3D', 'P2W', 'P1Y2M3DT4H5M6S', 'PT36H'],
    not: ['P', 'PT', 'P1DT', '3 days', 'P1W2D', 'P1Y2D'],
  },
  decimal: { fits: ['0', '-3', '12.50'], not: ['0,10', '01', '1.', 'four'] },
  money: { fits: ['-5 JPY'], not: ['4200', '4200 dollars', '4200 XXX', 'AUD 4200'] },
  currency: { not: ['aud', 'XXX', 'dollars'] },
  email: {
    fits: ['a.b+c@mail.example.org'],
    not: ['mia', 'mia@', '@example.com', 'a..b@example.com', 'a b@example.com', 'mia@exa_mple.com'],
  },
  'phone-number': { not: ['02 5550 0123', '+0123456789', '+61 2 5550 0123'] },
  uri: {
    fits: ['mailto:mia@example.com', 'https://example.com/a?b=c#d', 'urn:isbn:0306406157'],
    not: [
      'example.com',
      '/plan',
      'https://',
      'https:///plan',
      'https://example.com/a b',
      'https://example.com/%zz',
    ],
  },
  hostname: {
    fits: ['localhost'],
    not: ['https://example.com', '-a.com', 'a..b', 'a_b.com', `${'a'.repeat(64)}.com`],
  },
  ipv4: {
    fits: ['0.0.0.0', '255.255.255.255'],
    not: ['192.0.2.300', '192.0.2', '192.0.2.10.', '192.0.02.1', '1.2.3.4.5'],
  },
  ipv6: {
    fits: ['::', '::1', '1:2:3:4:5:6:7:8', '::ffff:192.0.2.1', '1::'],
    not: [
      '1:2:3',
      '1::2::3',
      ':::',
      '1:2:3:4:5:6:7:8:9',
      '12345::',
      '192.0.2.1',
      ':1:2:3:4:5:6:7',
      '::192.0.2.1:1',
    ],
  },
  uuid: { not: ['0f6d2c11', '0f6d2c11-4a7e-4a1d-9b3f-8c5e2a7d1b4g'] },
  'media-type': { fits: ['application/vnd.api+json'], not: ['png', 'image/', 'thing/png'] },
  'hex-color-code': { fits: ['#fff'], not: ['fff', '#ff', 'dark gray'] },
};

describe('named formats', () => {
  it('has cases for every format', () => {
    expect(Object.keys(cases).sort()).toEqual(Object.keys(SCHEMA_FORMATS).sort());
  });
  it.each(Object.entries(cases))('checks %s', (name, { fits = [], not }) => {
    const { test, example } = schemaFormat(name)!;
    expect([example, ...fits].filter((text) => !test(text))).toEqual([]);
    expect(not.filter(test)).toEqual([]);
  });

  const check = (slot: object, value: string | number | string[]) =>
    validateTree({
      schema: normalizeYSchemaObject({
        yschema: '0.1',
        name: 'Formats',
        nodes: { trip: { slots: { start: slot } } },
      }),
      tree: { trip: { start: value } },
    }).errors.map(({ code, message }) => `${code}: ${message}`);

  it('stops a day that does not exist, also inside a list', () => {
    expect(check({ type: 'string', format: 'date' }, '2027-04-10')).toEqual([]);
    expect(check({ type: 'string', format: 'date' }, '2027-02-31')).toEqual([
      'INVALID_PATTERN: start must be a valid date, such as 2027-04-10.',
    ]);
    expect(
      check({ type: 'array', items: { type: 'string', format: 'date' } }, ['2027-04-10', 'soon'])
    ).toHaveLength(1);
  });
  it('leaves unknown formats and values that are not text alone, as JSON Schema does', () => {
    expect(check({ type: 'string', format: 'our-code' }, 'anything')).toEqual([]);
    expect(check({ type: 'string', format: 'constructor' }, 'anything')).toEqual([]);
    expect(check({ format: 'date' }, 4)).toEqual([]);
  });
});
