import { describe, expect, it } from 'vitest';
import { calculateTable, tableRequest, tablesInText } from '../lib/workspace-assistant/table-tools';

const text = `# Workbook: costs.csv

## Sheet: Sheet1
Rows: 6 | Columns: 4

| Team | Month | Amount | Note |
| --- | --- | --- | --- |
| Support | 2026-01-31 | $1,200.10 | a \\| b |
| Support | 2026-02-28 | $0.20 |  |
| Sales | 2026-02-28 | ($50.00) | refund |
| Sales | 2026-03-31 | n/a | late |
| sales | 2026-03-31 | $10 | |

After the table.`;
const table = tablesInText(text)[0]!;
const run = (request: object) => calculateTable(table, tableRequest.parse(request));

describe('calculateTable', () => {
  it('reads stored spreadsheets, including escaped separators', () => {
    expect(table).toMatchObject({ sheet: 'Sheet1', columns: ['Team', 'Month', 'Amount', 'Note'] });
    expect(table.rows).toHaveLength(5);
    expect(table.rows[0]?.[3]).toBe('a | b');
  });

  it('adds every row exactly and reports what it left out', () => {
    const result = run({ calculate: [{ operation: 'sum', column: 'amount' }] });
    expect(result.results).toEqual([{ 'sum of Amount': 1160.3 }]);
    expect(result.warnings).toEqual([
      'Amount: some values are not plain numbers and were left out.',
    ]);
  });

  it('filters, groups and ranks', () => {
    expect(
      run({
        where: [{ column: 'Month', is: 'at_least', value: '2026-02-01' }],
        groupBy: ['Team'],
        calculate: [{ operation: 'count' }, { operation: 'max', column: 'Amount' }],
        sortBy: { column: 'max of Amount', descending: true },
      }).results
    ).toEqual([
      { Team: 'sales', rows: 1, 'max of Amount': 10 },
      { Team: 'Support', rows: 1, 'max of Amount': 0.2 },
      { Team: 'Sales', rows: 2, 'max of Amount': -50 },
    ]);
    expect(run({ where: [{ column: 'Team', is: 'equals', value: 'SALES' }] }).matchedRows).toBe(3);
  });

  it('calculates averages, medians and unique counts', () => {
    expect(
      run({
        where: [{ column: 'Amount', is: 'greater_than', value: 0 }],
        calculate: [
          { operation: 'average', column: 'Amount' },
          { operation: 'median', column: 'Amount' },
          { operation: 'count_unique', column: 'Team' },
        ],
      }).results
    ).toEqual([
      { 'average of Amount': 403.433333333, 'median of Amount': 10, 'count_unique of Team': 2 },
    ]);
  });

  it('says when rows are cut and when units are mixed', () => {
    expect(run({ limit: 2 })).toMatchObject({ partial: true, resultCount: 5, shown: 2 });
    const mixed = { columns: ['Price'], rows: [['$1'], ['€2']] };
    expect(
      calculateTable(
        mixed,
        tableRequest.parse({ calculate: [{ operation: 'sum', column: 'Price' }] })
      ).warnings
    ).toHaveLength(1);
  });

  it('names the available columns instead of guessing', () => {
    expect(() => run({ groupBy: ['Region'] })).toThrow('Columns: Team, Month, Amount, Note');
    expect(() => run({ calculate: [{ operation: 'sum' }] })).toThrow('needs a column');
  });
});
