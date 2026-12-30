import { type DragEvent, useRef, useState } from 'react';
import { readDroppedEntries } from '@/utils/droppedFiles';

/** Takes files dropped anywhere on an element. A `data-folder` inside it can be the target. */
export function useFileDrop(
  onFiles?: (dropped: { found: ReturnType<typeof readDroppedEntries>; into?: string }) => void
) {
  const [over, setOver] = useState<string>();
  const marked = useRef<Element | null>(null);
  const mark = (folder: Element | null) => {
    if (marked.current === folder) return;
    marked.current?.removeAttribute('data-over');
    folder?.setAttribute('data-over', '');
    marked.current = folder;
  };
  const folderAt = (event: DragEvent) =>
    event.target instanceof Element ? event.target.closest('[data-folder]') : null;
  const leave = () => {
    mark(null);
    setOver(undefined);
  };
  // Text or a link that is dragged stays with the browser.
  const takes = (event: DragEvent) => onFiles && event.dataTransfer.types.includes('Files');
  return {
    /** The name of the folder under the pointer, or nothing for the whole project. */
    over,
    target: {
      onDragOver: (event: DragEvent) => {
        if (!takes(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        const folder = folderAt(event);
        mark(folder);
        setOver(folder?.getAttribute('data-folder') ?? '');
      },
      onDragLeave: (event: DragEvent) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) leave();
      },
      onDrop: (event: DragEvent) => {
        if (!takes(event)) return;
        event.preventDefault();
        const into = folderAt(event)?.getAttribute('data-folder') ?? undefined;
        leave();
        onFiles?.({ found: readDroppedEntries(event.dataTransfer), into });
      },
    },
  };
}
