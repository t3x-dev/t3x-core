import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';

import { cn } from '@/utils/cn';

const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-[11px] font-medium w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary/90',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90',
        destructive:
          'border-transparent bg-destructive text-[var(--on-status)] [a&]:hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40',
        outline:
          'text-foreground border-[var(--stroke-default)] [a&]:hover:bg-accent [a&]:hover:text-accent-foreground',

        // =============================================================================
        // T3X Semantic Variants - Node Status Badges
        // =============================================================================

        selected:
          'border-[var(--action)]/20 bg-[var(--action-soft)] text-[var(--action)] shadow-none',

        // Commit badge - stable/versioned state
        commit:
          'border-[var(--commit)]/20 bg-[var(--commit-soft)] text-[var(--commit)] shadow-none',

        // Pending badge - work in progress
        pending:
          'border-[var(--accent-pending)]/20 bg-[var(--accent-pending)]/8 text-[var(--accent-pending)] shadow-none',

        // Branch badge - branch/path indicator
        branch:
          'border-[var(--accent-branch)]/20 bg-[var(--accent-branch)]/8 text-[var(--accent-branch)] shadow-none',

        // Main branch badge
        main: 'border-[var(--commit)]/20 bg-[var(--commit-soft)] text-[var(--commit)] shadow-none',

        // Conversation badge
        conversation:
          'border-[var(--accent-conversation)]/20 bg-[var(--accent-conversation)]/8 text-[var(--accent-conversation)] shadow-none',

        // Leaf badge - output/result artefact
        leaf: 'border-[var(--accent-leaf)]/20 bg-[var(--accent-leaf)]/8 text-[var(--accent-leaf)] shadow-none',

        // Success badge
        success:
          'border-[var(--status-success)]/20 bg-[var(--status-success)]/10 text-[var(--status-success)] shadow-none',

        // Warning badge
        warning:
          'border-[var(--status-warning)]/20 bg-[var(--status-warning)]/10 text-[var(--status-warning)] shadow-none',

        // Subtle variants for inline status
        'commit-subtle': 'border-[var(--commit)]/20 bg-[var(--commit-soft)] text-[var(--commit)]',
        'pending-subtle':
          'border-[var(--accent-pending)]/20 bg-[var(--accent-pending)]/8 text-[var(--accent-pending)]',
        'branch-subtle':
          'border-[var(--accent-branch)]/20 bg-[var(--accent-branch)]/8 text-[var(--accent-branch)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'span';

  return (
    <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
