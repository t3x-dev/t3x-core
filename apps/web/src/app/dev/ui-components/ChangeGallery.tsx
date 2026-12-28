'use client';

import { useState } from 'react';
import { ChangeCard } from '@/components/changes/ChangeCard';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import type { ChangeStage } from '@/components/changes/ChangeStatus';
import { Button } from '@/components/ui/button';
import { type ChangeKind, changeHeadline } from '@/domain/changes/changePresentation';
import styles from './ChangeGallery.module.css';

interface Example {
  crumbs: string[];
  kind: ChangeKind;
  before?: unknown;
  after?: unknown;
}

const ticket: Example[] = [
  {
    crumbs: ['Tools', 'Close tickets', 'Body'],
    kind: 'edited',
    before: 'Close a ticket when the customer confirms the fix.',
    after: 'Close a ticket when the customer confirms the fix, or after seven quiet days.',
  },
  {
    crumbs: ['Tools', 'Close tickets', 'Steps'],
    kind: 'edited',
    before: ['Read the thread', 'Check the status'],
    after: ['Read the thread', 'Check the status', 'Say why it was closed'],
  },
  { crumbs: ['Tools', 'Close tickets', 'Retry limit'], kind: 'edited', before: 3, after: 5 },
];

const values: Example[] = [
  { crumbs: ['Values', 'Added text'], kind: 'added', after: 'Reply within one hour.' },
  { crumbs: ['Values', 'Removed text'], kind: 'removed', before: 'Reply within one day.' },
  { crumbs: ['Values', 'Text to number'], kind: 'edited', before: '60', after: 60 },
  { crumbs: ['Values', 'Empty text to null'], kind: 'edited', before: '', after: null },
  {
    crumbs: ['Values', 'Rewritten text'],
    kind: 'edited',
    before: 'Ask the customer for the order number first.',
    after: 'Look up recent orders before you reply, then confirm the right one.',
  },
  {
    crumbs: ['Values', 'Object to object'],
    kind: 'edited',
    before: { owner: 'Support', hours: 24 },
    after: { owner: 'Success', hours: 8 },
  },
  {
    crumbs: ['Values', 'Reordered list'],
    kind: 'edited',
    before: ['Billing', 'Shipping', 'Returns'],
    after: ['Returns', 'Billing', 'Shipping'],
  },
  {
    crumbs: ['Values', 'Object'],
    kind: 'added',
    after: { owner: 'Support', hours: 24, channels: ['Email', 'Chat'], escalate: true },
  },
];

const moves: Example[] = [
  {
    crumbs: ['Later', 'List open changes'],
    kind: 'moved',
    before: 'Requirements',
    after: 'Later',
  },
  {
    crumbs: ['Later', 'List open changes', 'Priority'],
    kind: 'edited',
    before: 'must',
    after: 'could',
  },
  { crumbs: ['Requirements', 'Share link'], kind: 'renamed', before: 'Link', after: 'Share link' },
  {
    crumbs: ['Plans', 'Goal'],
    kind: 'moved',
    before: 'The first plan › Summary of what we agreed › Outcome',
    after: 'Plans › Goal',
  },
];

const stages: Record<'proposed' | 'draft' | 'review' | 'committed', [string, string]> = {
  proposed: ['Nothing is saved yet.', 'Apply to draft'],
  draft: ['Saved, not reviewed.', 'Review changes'],
  review: ['4 of 4 checks passed.', 'Approve and commit'],
  committed: ['Commit #12 on main.', 'View in History'],
};
const order = Object.keys(stages) as (keyof typeof stages)[];

function Rows({ examples }: { examples: Example[] }) {
  const [open, setOpen] = useState<string>();
  return (
    <ChangeRows>
      {examples.map((example) => {
        const key = example.crumbs.join('/');
        return (
          <ChangeRow
            key={key}
            {...example}
            expanded={open === key}
            onToggle={() => setOpen(open === key ? undefined : key)}
          >
            <code>{key}</code>
          </ChangeRow>
        );
      })}
    </ChangeRows>
  );
}

/** Every state of the shared change card, for checking one design in every appearance. */
export function ChangeGallery() {
  const [stage, setStage] = useState<ChangeStage & keyof typeof stages>('proposed');
  const [proof, action] = stages[stage];
  const next = order[(order.indexOf(stage) + 1) % order.length]!;
  return (
    <section aria-labelledby="changes-heading">
      <h2 id="changes-heading" className="text-lg font-semibold">
        Show a change
      </h2>
      <div className={styles.grid}>
        <ChangeCard
          label="Change through its stages"
          stage={stage}
          title={changeHeadline(ticket)}
          proof={proof}
          action={
            <Button type="button" onClick={() => setStage(next)}>
              {action}
            </Button>
          }
        >
          <Rows examples={ticket} />
        </ChangeCard>
        <ChangeCard
          label="Every kind of value"
          stage="earlier"
          title={changeHeadline(values)}
          notice={<p>A warning or a recovery step stays above the action.</p>}
        >
          <Rows examples={values} />
        </ChangeCard>
        <ChangeCard label="Moved and renamed items" stage="earlier" title={changeHeadline(moves)}>
          <Rows examples={moves} />
        </ChangeCard>
      </div>
      <h2 className="mt-7 text-lg font-semibold">Corners and spacing</h2>
      <ul className={styles.tokens}>
        <li data-token="surface">Surface 8</li>
        <li data-token="control">Control 6</li>
        <li data-token="mark">Mark 4</li>
        <li data-token="pill">Pill</li>
        {[4, 8, 12, 16, 24].map((size) => (
          <li key={size} style={{ padding: size }}>
            Space {size}
          </li>
        ))}
      </ul>
    </section>
  );
}
