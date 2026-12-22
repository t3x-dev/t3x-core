'use client';

import { PanelTop, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { shortHash } from '@/domain/format/formatters';
import { type ArtifactProps, StateArtifactContent } from './StateArtifactContent';

export function StateArtifactDialog({
  open,
  onOpenChange,
  ...props
}: ArtifactProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <PanelTop aria-hidden="true" /> View share card
        </Button>
      </DialogTrigger>
      <DialogContent
        className="flex max-h-[calc(100dvh_-_1.5rem)] w-[calc(100%_-_1.5rem)] max-w-[48rem] flex-col gap-0 overflow-hidden rounded-xl bg-background/85 p-0 backdrop-blur-md data-[state=closed]:animate-none! data-[state=open]:animate-none! sm:max-h-[calc(100dvh_-_3rem)] sm:max-w-[48rem] dark:bg-background/85 dark:backdrop-blur-md"
        overlayClassName="backdrop-blur-[2px]"
        showCloseButton={false}
      >
        {open ? (
          <StateArtifactContent cardLabels key={props.commitDigest} {...props}>
            {({ copy, exportMenu, feedback, preview }) => (
              <>
                <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-background/65 px-4 py-3 sm:px-6">
                  <div className="min-w-0">
                    <DialogTitle>Share card</DialogTitle>
                    <DialogDescription className="mt-1 break-words">
                      {props.projectName} ·{' '}
                      <code title={props.commitDigest}>{shortHash(props.commitDigest)}</code>
                    </DialogDescription>
                  </div>
                  <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                    {copy}
                    {exportMenu}
                    <DialogClose asChild>
                      <Button size="icon-sm" variant="ghost" aria-label="Close share card">
                        <X aria-hidden="true" />
                      </Button>
                    </DialogClose>
                  </div>
                </header>
                {feedback && <div className="border-b px-4 py-2 sm:px-6">{feedback}</div>}
                {preview}
              </>
            )}
          </StateArtifactContent>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
