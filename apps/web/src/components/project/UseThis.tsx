'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AddToStudio } from '@/components/schemas/AddToStudio';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useNewProject } from '@/hooks/projects/useNewProject';
import type { ProjectSource } from '@/hooks/projects/useRepositorySetup';
import { NewProjectForm } from './NewProjectForm';

/** One button on every public project: make it yours. */
export function UseThis({
  source,
  title,
  signInHref,
}: {
  source: ProjectSource;
  title: string;
  /** Someone without an account signs in first and returns to the same page. */
  signInHref?: string;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<'new' | 'existing'>('new');
  if (signInHref)
    return (
      <Button asChild size="sm">
        <Link href={signInHref}>Use this</Link>
      </Button>
    );
  // Only an official template can add its structure to a project so far.
  const template = source.kind === 'template' && source.structure ? source : null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setTarget('new');
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">Use this</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-32px)] grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Use {title}</DialogTitle>
          <DialogDescription>
            {target === 'new'
              ? 'You get your own copy with its own history.'
              : 'Add its structure to a project you have.'}
          </DialogDescription>
        </DialogHeader>
        {template ? (
          <SegmentedControl
            ariaLabel="Where it goes"
            className="h-9"
            value={target}
            onValueChange={setTarget}
            items={[
              { value: 'new', label: 'New project' },
              { value: 'existing', label: 'A project you have' },
            ]}
          />
        ) : null}
        {template && target === 'existing' ? (
          <AddToStudio
            layout="inline"
            title={title}
            defaultProjectId=""
            requireSelection
            onAdded={() => setOpen(false)}
            source={{
              canonicalName: template.name,
              version: template.version,
              expectedHash: template.hash,
            }}
          />
        ) : (
          <Copy source={source} title={title} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Copy({ source, title }: { source: ProjectSource; title: string }) {
  const suggestion = source.kind === 'template' ? source.name.split('/').at(-1)! : title;
  const form = useNewProject({ suggestion, source });
  return <NewProjectForm form={form} />;
}
