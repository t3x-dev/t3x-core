'use client';
import { Globe2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { exploreContentPath } from '@/domain/project/exploreLocation';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { useContentPublication } from '@/hooks/commits/useContentPublication';
import { ContentReading } from './ContentReading';

type Props = { projectId: string; namespace?: string; commitDigest: string };
export function PublishContentButton(props: Props) {
  const { accounts, error } = useNamespaceAccounts();
  const account = accounts.find((a) => a.namespace.slug === props.namespace);
  if (error || !account?.authorized_actions.includes('content:manage')) return null;
  return (
    <PublicationDialog
      key={JSON.stringify([
        props.projectId,
        props.commitDigest,
        account.current_membership.membership_id,
      ])}
      {...props}
    />
  );
}

function PublicationDialog({ projectId, commitDigest }: Props) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [tags, setTags] = useState('');
  const { review, published, error, busy, running, submit, reset } =
    useContentPublication(projectId);
  function send() {
    const input = {
      title: title.trim(),
      summary: summary.trim(),
      tags: [
        ...new Set(
          tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        ),
      ],
      commitDigest,
    };
    void submit(input);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (running.current) return;
        setOpen(next);
        if (next) {
          reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="canvas-outline">
          <Globe2 size={14} /> Publish Content
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {published
              ? 'Content published'
              : review
                ? 'Review public snapshot'
                : 'Publish Content'}
          </DialogTitle>
          <DialogDescription>
            {published
              ? 'Readers can open this fixed version.'
              : review
                ? 'Anyone can read the body and links shown below. The snapshot stays public if its source becomes private or is deleted. A space administrator can withdraw the public link. Downloaded copies remain with readers.'
                : 'Choose the title and directory details for this committed version.'}
          </DialogDescription>
        </DialogHeader>
        {published ? (
          <Link className="underline" href={exploreContentPath(published)}>
            Open published snapshot
          </Link>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <p className="break-all text-xs">
              Source commit (author view) <code>{commitDigest}</code>
            </p>
            {review ? (
              <ContentReading publication={review.preview.publication} />
            ) : (
              <fieldset className="grid gap-3" disabled={busy}>
                <label className="grid gap-1 text-sm">
                  Title
                  <input
                    className="rounded-md border p-2"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    maxLength={160}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Summary
                  <textarea
                    className="rounded-md border p-2"
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    maxLength={2000}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Tags (comma-separated)
                  <input
                    className="rounded-md border p-2"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                  />
                </label>
              </fieldset>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              {review && (
                <Button
                  variant="outline"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    reset();
                  }}
                >
                  Edit and preview again
                </Button>
              )}
              <Button type="submit" disabled={busy || !title.trim()}>
                {busy ? 'Working…' : review ? 'Confirm publication' : 'Preview public snapshot'}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
