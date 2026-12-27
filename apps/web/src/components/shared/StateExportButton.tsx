'use client';

import { Download, Loader2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useStateExport } from '@/hooks/commits/useStateExport';
import { useViewPreference } from '@/hooks/shared/useViewPreference';

function ExportChoice<Value extends string>({
  legend,
  name,
  options,
  value,
  disabled,
  onChange,
}: {
  legend: string;
  name: string;
  options: Record<Value, string>;
  value: Value;
  disabled: boolean;
  onChange: (value: Value) => void;
}) {
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-wrap gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      {(Object.entries(options) as [Value, string][]).map(([option, label]) => (
        <label
          key={option}
          className="flex flex-1 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-[var(--stroke-default)] px-3 py-2 text-sm has-checked:border-[var(--accent-commit)] has-checked:bg-[var(--accent-commit-soft)]"
        >
          <input
            type="radio"
            className="accent-[var(--accent-commit)]"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function StateExportButton({
  projectId,
  commitDigest,
  renderTrigger,
  restoreFocus,
}: {
  renderTrigger?: (control: { open: boolean; supported: boolean; show: () => void }) => ReactNode;
  restoreFocus?: () => void;
  projectId: string;
  commitDigest: string;
}) {
  const [open, setOpen] = useState(false);
  const { value: format, select: setFormat } = useViewPreference({
    key: 't3x.state.export-format',
    options: ['json', 'yaml'],
    defaultValue: 'yaml',
  });
  const [scope, setScope] = useState<'document' | 'full-state-value'>('document');
  const { pending, error, downloaded, supported, download, reset } = useStateExport(
    projectId,
    commitDigest
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setOpen(next);
          reset();
        }
      }}
    >
      {renderTrigger ? (
        renderTrigger({
          open,
          supported,
          show: () => {
            if (!supported) return;
            reset();
            setOpen(true);
          },
        })
      ) : (
        <DialogTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="canvas-outline"
            className="h-7 px-2.5 text-xs"
            disabled={!supported}
          >
            <Download className="size-3.5" /> Export
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (restoreFocus) {
            event.preventDefault();
            restoreFocus();
          }
        }}
        className="max-h-[calc(100dvh-2rem)] overflow-auto rounded-[var(--radius-lg)] bg-[var(--surface-card)] sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Export State</DialogTitle>
          <DialogDescription>
            {scope === 'document'
              ? 'Download the fields at this commit as an ordinary file, without T3X’s storage layout or the root name.'
              : 'Download the full State at this commit in T3X’s storage layout, including all fields and relations.'}{' '}
            Tree filters and collapsed rows do not change the file.
          </DialogDescription>
        </DialogHeader>
        <p className="break-all font-mono text-xs text-[var(--text-secondary)]">{commitDigest}</p>
        <ExportChoice
          legend="Contents"
          name="state-export-scope"
          options={{ document: 'Plain file', 'full-state-value': 'Full State' }}
          value={scope}
          disabled={pending}
          onChange={(value) => {
            setScope(value);
            reset();
          }}
        />
        <ExportChoice
          legend="Format"
          name="state-export-format"
          options={{ yaml: 'YAML', json: 'JSON' }}
          value={format}
          disabled={pending}
          onChange={(value) => {
            setFormat(value);
            reset();
          }}
        />
        <p className="text-xs text-[var(--text-tertiary)]">
          {format === 'yaml'
            ? 'Normalized YAML omits the original comments and formatting.'
            : 'Normalized JSON.'}
        </p>
        {error && (
          <p role="alert" className="text-sm text-[var(--status-error)]">
            {error}
          </p>
        )}
        {downloaded && <output className="text-sm">Download started.</output>}
        <Button
          type="button"
          className="rounded-[var(--radius-md)]"
          onClick={() => download(format, scope)}
          disabled={pending}
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {pending ? 'Preparing…' : 'Download'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
