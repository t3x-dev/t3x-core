import { BookOpenCheck, Check, Compass, Lightbulb } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  PROPOSAL_POSTURE_OPTIONS,
  proposalPostureOption,
} from '@/components/workspaces/ProposalPostureSelector';
import type { WorkspaceProposalPosture } from '@/types/workspaces';
import styles from './RichMessage.module.css';

const icons = { source_only: BookOpenCheck, guided: Compass, recommend: Lightbulb };
export function ProposalMode({
  value,
  change,
  disabled,
}: {
  value: WorkspaceProposalPosture;
  change: (value: WorkspaceProposalPosture) => void;
  disabled: boolean;
}) {
  const Icon = icons[value];
  const selected = proposalPostureOption(value);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={styles.mode}
              aria-label={`Proposal mode · ${selected.shortLabel}`}
              disabled={disabled}
            >
              <Icon size={16} />
              {value !== 'guided' && <span>{selected.shortLabel}</span>}
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {selected.shortLabel} · {selected.policy}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="end">
        <DropdownMenuLabel>Proposal mode</DropdownMenuLabel>
        {PROPOSAL_POSTURE_OPTIONS.map((option) => {
          const ModeIcon = icons[option.value];
          return (
            <DropdownMenuItem
              key={option.value}
              title={option.description}
              aria-description={option.title}
              onSelect={() => change(option.value)}
            >
              <ModeIcon size={16} />
              {option.shortLabel}
              {value === option.value && (
                <Check className="ml-auto" size={14} aria-label="Selected" />
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
