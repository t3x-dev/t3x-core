import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/utils/cn';

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all duration-100 active:scale-[0.98] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          'bg-[var(--action)] text-[var(--on-accent)] shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.18)] hover:bg-[var(--action-hover)] active:bg-[var(--action-pressed)] active:shadow-none',
        destructive:
          'bg-destructive text-[var(--on-status)] hover:bg-[var(--destructive-hover)] focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40',
        outline:
          'border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/40 dark:border-input',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',

        // =============================================================================
        // T3X Semantic Variants - Canvas Actions
        // =============================================================================

        // Saves a commit. Graphite, like every other main action.
        commit:
          'bg-[var(--commit)] text-[var(--on-accent)] shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.18)] hover:bg-[var(--commit-hover)] active:bg-[var(--commit-pressed)] active:shadow-none',

        // Pending or draft work - Amber
        pending:
          'bg-[var(--accent-pending)] text-[var(--on-accent)] shadow-sm hover:bg-[var(--accent-pending)]/90 focus-visible:ring-[var(--accent-pending)]/30 active:bg-[var(--accent-pending)]/95',

        // Branch action - Graphite
        branch:
          'bg-[var(--accent-branch)] text-[var(--on-accent)] shadow-sm hover:bg-[var(--accent-branch)]/90 focus-visible:ring-[var(--accent-branch)]/30 active:bg-[var(--accent-branch)]/95',

        // Output action - Graphite
        leaf: 'bg-[var(--accent-leaf)] text-[var(--on-accent)] shadow-sm hover:bg-[var(--accent-leaf)]/90 focus-visible:ring-[var(--accent-leaf)]/30 active:bg-[var(--accent-leaf)]/95',

        // Canvas ghost - Subtle for toolbar actions
        'canvas-ghost':
          'text-[var(--text-secondary)] hover:bg-[var(--hover-bg)] hover:text-[var(--text-primary)] active:bg-[var(--active-bg)]',

        // Canvas outline - For secondary canvas actions
        'canvas-outline':
          'border border-[var(--stroke-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] shadow-sm hover:bg-[var(--hover-bg)] hover:border-[var(--stroke-strong)] hover:text-[var(--text-primary)]',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
