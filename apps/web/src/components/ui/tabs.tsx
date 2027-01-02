'use client';

import * as TabsPrimitive from '@radix-ui/react-tabs';
import type * as React from 'react';

import { cn } from '@/utils/cn';

/**
 * The parts of a page: words on a line, as on every list and detail page. For a small choice inside
 * a card, such as Split or Unified, use SegmentedControl.
 */
function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  );
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'flex flex-wrap items-center gap-x-[22px] border-b border-[var(--stroke-default)]',
        className
      )}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        '-mb-px inline-flex h-11 items-center gap-2 whitespace-nowrap border-b-2 border-transparent text-[13px] font-medium text-[var(--text-secondary)]',
        'hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-50',
        'data-[state=active]:border-[var(--accent-commit)] data-[state=active]:text-[var(--text-primary)]',
        'focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--ring)]',
        '[&>span]:font-normal [&>span]:tabular-nums [&>span]:text-[var(--text-secondary)] [&_svg]:size-3.5 [&_svg]:shrink-0',
        className
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
