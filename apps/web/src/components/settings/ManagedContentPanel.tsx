'use client';
import type { ManagedContentSummary } from '@t3x-dev/api-client';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  normalizedTagDraft,
  PublicCatalogTagsInput,
} from '@/components/explore/PublicCatalogTagsInput';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { formatUserFacingError } from '@/domain/format/errors';
import { formatDate } from '@/domain/format/formatters';
import { exploreContentPath } from '@/domain/project/exploreLocation';
import { useManagedContent } from '@/hooks/settings/useManagedContent';
import { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import { NamespaceSettingsRecovery } from './NamespaceSettingsRecovery';

export function ManagedContentPanel() {
  const context = useSettingsNamespace();
  const { account } = context;
  if (!account) return <NamespaceSettingsRecovery context={context} />;
  if (!account.authorized_actions.includes('content:manage'))
    return <p>Only current namespace owners and admins can manage published Content.</p>;
  return (
    <>
      <p className="mb-5 text-sm text-[var(--text-secondary)]">
        Snapshots published by {account.namespace.display_name}.
      </p>
      <SnapshotList
        key={account.current_membership.membership_id}
        namespaceId={account.namespace.namespace_id}
        refreshAuthority={context.refetch}
      />
    </>
  );
}

function SnapshotList({
  namespaceId,
  refreshAuthority,
}: {
  namespaceId: string;
  refreshAuthority: () => void;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<ManagedContentSummary>();
  const [editing, setEditing] = useState<ManagedContentSummary>();
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editTags, setEditTags] = useState({ tags: [] as string[], input: '' });
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState('');
  const page = useManagedContent(namespaceId, cursors.at(-1) ?? null, refreshAuthority);

  function openEditor(item: ManagedContentSummary) {
    setEditTitle(item.title);
    setEditSummary(item.summary);
    setEditTags({ tags: item.tags, input: '' });
    setEditing(item);
  }

  async function saveMetadata() {
    if (!editing || busy || !editTitle.trim()) return;
    const item = editing;
    setBusy(item.snapshotId);
    setMessage('');
    try {
      await page.updateMetadata(item.snapshotId, {
        title: editTitle.trim(),
        summary: editSummary.trim(),
        tags: normalizedTagDraft(editTags),
      });
      setEditing(undefined);
      setMessage(`Updated “${editTitle.trim()}”.`);
    } catch (error) {
      toast.error(`Could not update “${item.title}”.`, {
        description: formatUserFacingError(error, 'Try again.'),
      });
    } finally {
      setBusy(undefined);
    }
  }

  async function confirm() {
    if (!selected || busy) return;
    setSelected(undefined);
    setBusy(selected.snapshotId);
    setMessage('');
    try {
      await page.withdraw(selected.snapshotId);
      setMessage(`Withdrew “${selected.title}”.`);
    } catch (error) {
      toast.error(`Could not withdraw “${selected.title}”.`, {
        description: formatUserFacingError(error, 'Try again.'),
      });
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <div className="grid min-w-0 gap-4">
      {message && <output>{message}</output>}
      {page.isLoading ? (
        <output>Loading snapshots…</output>
      ) : page.error ? (
        <div role="alert">
          <p>{formatUserFacingError(page.error, 'Could not load snapshots.')}</p>
          <Button variant="link" onClick={page.refetch}>
            Try again
          </Button>
        </div>
      ) : (
        page.data && (
          <>
            {page.data.items.length === 0 ? (
              <p>{cursors.length ? 'No more snapshots.' : 'No snapshots published yet.'}</p>
            ) : (
              <ul
                aria-label="Managed snapshots"
                className="divide-y divide-[var(--stroke-divider)]"
              >
                {page.data.items.map((item) => (
                  <li
                    key={item.snapshotId}
                    className="flex flex-wrap items-center justify-between gap-4 py-4"
                  >
                    <div className="min-w-0 flex-1">
                      {item.status === 'published' ? (
                        <Link
                          href={exploreContentPath(item.snapshotId)}
                          className="font-semibold break-words underline-offset-4 hover:underline"
                        >
                          {item.title}
                        </Link>
                      ) : (
                        <strong className="break-words">{item.title}</strong>
                      )}
                      <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        Published{' '}
                        <time dateTime={item.publishedAt}>{formatDate(item.publishedAt)}</time>
                        {item.status === 'withdrawn' && (
                          <>
                            {' '}
                            · Withdrawn{' '}
                            {item.withdrawnAt && (
                              <time dateTime={item.withdrawnAt}>
                                {formatDate(item.withdrawnAt)}
                              </time>
                            )}
                          </>
                        )}
                      </p>
                    </div>
                    {item.status === 'published' && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!!busy}
                          aria-label={`Edit ${item.title}`}
                          onClick={() => openEditor(item)}
                        >
                          Edit public details
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!!busy}
                          aria-label={`Withdraw ${item.title}`}
                          onClick={() => setSelected(item)}
                        >
                          {busy === item.snapshotId ? 'Withdrawing…' : 'Withdraw'}
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(cursors.length > 0 || page.data.next_cursor) && (
              <nav aria-label="Snapshot pages" className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!busy || !cursors.length}
                  onClick={() => setCursors(cursors.slice(0, -1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!busy || !page.data.next_cursor}
                  onClick={() => {
                    if (page.data?.next_cursor) setCursors([...cursors, page.data.next_cursor]);
                  }}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )
      )}
      {selected && (
        <AlertDialog
          open
          title={`Withdraw “${selected.title}”?`}
          description="The public link and directory entries will become unavailable. Readers may keep copies they already downloaded."
          confirmLabel="Withdraw snapshot"
          variant="destructive"
          onConfirm={() => void confirm()}
          onOpenChange={(open) => {
            if (!open) setSelected(undefined);
          }}
        />
      )}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open && !busy) setEditing(undefined);
        }}
      >
        <DialogContent className="max-h-[85dvh] min-w-0 overflow-x-hidden overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit public Content details</DialogTitle>
            <DialogDescription>The fixed body and snapshot link stay the same.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <label className="grid gap-1 text-sm" htmlFor="content-metadata-title">
              Title
              <Input
                id="content-metadata-title"
                value={editTitle}
                maxLength={160}
                onChange={(event) => setEditTitle(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm" htmlFor="content-metadata-summary">
              Summary
              <Textarea
                id="content-metadata-summary"
                value={editSummary}
                maxLength={2000}
                onChange={(event) => setEditSummary(event.target.value)}
              />
            </label>
            <PublicCatalogTagsInput
              type="content"
              value={editTags}
              onChange={setEditTags}
              maxCount={24}
              maxLength={64}
              disabled={Boolean(busy)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditing(undefined)}
              disabled={Boolean(busy)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void saveMetadata()}
              disabled={
                Boolean(busy) || !editTitle.trim() || normalizedTagDraft(editTags).length > 24
              }
            >
              {busy ? 'Saving…' : 'Save public details'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
