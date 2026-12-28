import { useState } from 'react';
import { ItemList, ItemRow, PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import type { ItemStatus } from '@/domain/format/itemStatus';

const rows: { name: string; value: string; who: string; status?: ItemStatus; note?: string }[] = [
  { name: 'Budget and Day 2', value: 'A$4,700, Tea ceremony', who: '@dana', status: 'Draft' },
  { name: 'Hotel', value: 'Gion, 4 nights', who: 'Claude for @dana', status: 'Needs decision' },
  {
    name: 'Flights',
    value: 'Two adults, one child',
    who: '@lin',
    status: 'Blocked',
    note: 'A required field is empty.',
  },
  { name: 'Day 3', value: 'Arashiyama', who: '@lin', status: 'Ready' },
  { name: 'Title', value: 'Kyoto in spring', who: '@dana', status: 'Done' },
  { name: 'Dates', value: '3 to 9 April', who: '@dana' },
];

/** The layout that Reviews, pull requests, State and History share. */
export function ListGallery() {
  const [open, setOpen] = useState<string | undefined>('Flights');
  return (
    <section aria-label="Lists of work">
      <PageTitle title="Lists of work" action={<Button size="sm">Main action</Button>} />
      <PageNumbers
        items={[
          { label: 'Needs decision', value: 1 },
          { label: 'Blocked', value: 1 },
          { label: 'Ready', value: 1 },
          { label: 'Finished a day', value: [1, 0, 2, 4, 3, 0, 2] },
        ]}
      />
      <PageNumbers
        items={[
          { label: 'AI today', value: '$0.04', limit: { of: '$0.10', used: 0.4 } },
          { label: 'Storage', value: '16 MB', limit: { of: '20 MB', used: 0.8 } },
          { label: 'Private repositories', value: 5, limit: { of: '5', used: 1 } },
        ]}
      />
      <ItemList label="Example rows" columns={['Name', 'Value', 'Who', 'Status', 'Time']}>
        {rows.map(({ note, ...row }, index) => (
          <ItemRow
            key={row.name}
            {...row}
            time={new Date(Date.UTC(2026, 11, 20 - index)).toISOString()}
            open={open === row.name}
            onOpen={() => setOpen(open === row.name ? undefined : row.name)}
          >
            {note ?? 'Details open here.'}
          </ItemRow>
        ))}
      </ItemList>
    </section>
  );
}
