import { Check, PanelRightOpen, Plus } from 'lucide-react';
import { Fragment, type Ref, useRef } from 'react';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import palette from './palette.module.css';
import styles from './Shell.module.css';
import type { Tool } from './shell';

export function ToolPicker({
  tools,
  tabs,
  onSelect,
  resume,
  triggerRef,
  compact = false,
}: {
  tools: Tool[];
  tabs: string[];
  onSelect: (id: string) => void;
  resume?: () => void;
  triggerRef?: Ref<HTMLButtonElement>;
  compact?: boolean;
}) {
  const selected = useRef(false);
  const label = compact ? '添加工具' : '打开工具';
  const trigger = (
    <button
      type="button"
      ref={triggerRef}
      className={compact ? styles.iconButton : styles.open}
      title={label}
      aria-label={label}
      onClick={resume}
    >
      {compact ? (
        <Plus size={18} />
      ) : (
        <>
          <PanelRightOpen size={16} />
          {label}
        </>
      )}
    </button>
  );
  if (resume) return trigger;
  return (
    <Popover>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        className={`${palette.scope} ${styles.menu}`}
        aria-label="选择工具"
        collisionPadding={12}
        sideOffset={6}
        align="end"
        onCloseAutoFocus={(event) => {
          if (selected.current) event.preventDefault();
          selected.current = false;
        }}
      >
        {tools.map(({ id, label, icon: Icon, tone, group }, index) => (
          <Fragment key={id}>
            {(index === 0 || tools[index - 1].group !== group) && <h3>{group ?? '选择工具'}</h3>}
            <PopoverClose asChild>
              <button
                type="button"
                onClick={() => {
                  selected.current = true;
                  onSelect(id);
                }}
              >
                <Icon size={17} data-tone={tone} />
                {label}
                {tabs.includes(id) && <Check size={15} aria-label="已打开" />}
              </button>
            </PopoverClose>
          </Fragment>
        ))}
      </PopoverContent>
    </Popover>
  );
}
