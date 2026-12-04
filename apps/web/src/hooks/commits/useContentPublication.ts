'use client';
import type { ContentSnapshotPreview, ContentSnapshotPreviewInput } from '@t3x-dev/api-client';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { formatUserFacingError } from '@/domain/format/errors';
import { previewContent, publishContent } from '@/infrastructure/contentSnapshots';
import { ApiError } from '@/infrastructure/core';

export function useContentPublication(projectId: string) {
  const [review, setReview] = useState<{
    input: ContentSnapshotPreviewInput;
    preview: ContentSnapshotPreview;
  }>();
  const [published, setPublished] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function submit(input: ContentSnapshotPreviewInput) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      if (review) {
        const result = await publishContent(projectId, review.input, review.preview.previewDigest);
        if (result.status === 'withdrawn') {
          setError('This publication has already been withdrawn.');
          setReview(undefined);
        } else setPublished(result.snapshotId);
      } else {
        setReview({ input, preview: await previewContent(projectId, input) });
      }
    } catch (err) {
      const message = formatUserFacingError(err, 'Could not complete publication.');
      if (err instanceof ApiError && ['FORBIDDEN', 'UNAUTHORIZED'].includes(err.code)) {
        // Session refresh can unmount the dialog before its inline feedback renders.
        toast.error(review ? 'Publication was denied.' : 'Preview was denied.', {
          description: message,
        });
      } else setError(message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function reset() {
    setError('');
    setReview(undefined);
    setPublished('');
  }
  return { review, published, error, busy, running, submit, reset };
}
