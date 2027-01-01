import { Cloud, Cpu, Gauge, Layers, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useChatSessionStore } from '@/store/chatSessionStore';
import styles from './ModelControls.module.css';

const panes = {
  model: { label: 'Model', icon: Cpu },
  provider: { label: 'Provider', icon: Cloud },
  effort: { label: 'Effort', icon: Gauge },
  context: { label: 'Context', icon: Layers },
};
export type SelectorPane = keyof typeof panes;

// This presentation shares choices, actions and capability checks with the full selector.
export function ModelControls({
  open,
  setOpen,
  active,
  select,
  setFast,
  modelLabel,
  values,
  reasoning,
  oneProvider,
  children,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
  active: SelectorPane;
  select: (value: SelectorPane) => void;
  setFast: (enabled: boolean) => void;
  modelLabel: string;
  values: Record<SelectorPane, string>;
  reasoning: boolean;
  /** There is nothing to choose, so the provider is not offered. */
  oneProvider: boolean;
  children: ReactNode;
}) {
  const fast = useChatSessionStore((state) => state.fastEnabled);
  const enabled = fast && reasoning;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.trigger}
          aria-label={`Select model · ${modelLabel}`}
          title={modelLabel}
        >
          {enabled ? (
            <Zap size={15} aria-hidden="true" data-tone="blue" />
          ) : (
            <Cpu size={15} aria-hidden="true" />
          )}
          <span>{values.model}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        collisionPadding={10}
        aria-label="Model preferences"
        className={styles.picker}
        sideOffset={10}
        onOpenAutoFocus={(event) => {
          const field =
            event.currentTarget instanceof HTMLElement
              ? event.currentTarget.querySelector<HTMLElement>(
                  'input, [role=menuitemradio][aria-checked=true]'
                )
              : null;
          if (field) {
            event.preventDefault();
            field.focus();
          }
        }}
      >
        <div className={styles.toolbar}>
          {(Object.keys(panes) as SelectorPane[]).map((key) => {
            if (key === 'provider' && oneProvider) return null;
            const { icon: Icon, label } = panes[key];
            const description = `${label} · ${values[key]}`;
            return (
              <Tooltip key={key}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-pressed={active === key}
                    aria-label={description}
                    disabled={key === 'effort' && !reasoning}
                    onClick={() => select(key)}
                  >
                    <Icon size={16} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{description}</TooltipContent>
              </Tooltip>
            );
          })}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label="Fast responses"
                disabled={!reasoning}
                onClick={() => setFast(!enabled)}
              >
                <Zap size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent>Fast responses · {enabled ? 'On' : 'Off'}</TooltipContent>
          </Tooltip>
        </div>
        <div className={styles.caption}>
          <strong>{panes[active].label}</strong>
          <span>{active === 'model' ? values.provider : values[active]}</span>
        </div>
        <div role="menu" className={styles.options} aria-label={panes[active].label}>
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}
