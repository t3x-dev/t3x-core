import { FileText, ImageIcon, LoaderCircle, Paperclip, X } from 'lucide-react';
import Image from 'next/image';
import { type ClipboardEvent, type DragEvent, useRef, useState } from 'react';
import {
  CHAT_ATTACHMENT_ACCEPT,
  chatAttachmentKind,
  clipboardFiles,
  fileToAttachedImage,
} from '@/components/generation/attachedImageFile';
import { unsupportedChatMaterialSourceMessage } from '@/components/import/documentAcceptTypes';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { ChatMessage, ChatMessageImage } from '@/hooks/conversations/useChatHistory';
import { useMaterialImageSrc } from '@/hooks/materials/useMaterialImageSrc';
import { useSourceThreadSessionState } from '@/hooks/sourceThreads/sourceThreadSession';
import type { SendMessageOptions } from '@/hooks/sourceThreads/workspaceOutbox';
import type { LiveSession } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { AttachedImage } from '@/types/generation';
import styles from './ChatAttachments.module.css';

export function useChatAttachments(session: LiveSession, canEdit: boolean) {
  const { thread, chat } = session;
  // Compose and Shell share the same tab-local draft, including a pending send.
  const [files, setFiles] = useSourceThreadSessionState<File[]>(
    thread,
    'compose.attachedFiles',
    []
  );
  const [images, setImages] = useSourceThreadSessionState<AttachedImage[]>(
    thread,
    'compose.attachedImages',
    []
  );
  const [reading, setReading] = useSourceThreadSessionState(thread, 'shell.readingImages', 0);
  const [error, setError] = useSourceThreadSessionState(thread, 'shell.attachmentError', '');
  const [drag, setDrag] = useState(false);
  const disabled = !canEdit || chat.isLoading;
  const options = { files, images };
  const hasFiles = !!(files.length || images.length);
  async function add(batch: File[]) {
    if (!batch.length || disabled) return;
    session.ensureSelection();
    const documents: File[] = [];
    const pictures: File[] = [];
    const problems: string[] = [];
    for (const file of batch) {
      const kind = chatAttachmentKind(file);
      if (kind === 'image') {
        pictures.push(file);
        continue;
      }
      const reason = unsupportedChatMaterialSourceMessage(file);
      if (reason || !kind) problems.push(`${file.name} · ${reason ?? 'Unsupported file type.'}`);
      else documents.push(file);
    }
    setError(problems.join(' '));
    if (documents.length) setFiles((current) => [...current, ...documents]);
    if (!pictures.length) return;
    setReading((current) => current + 1);
    try {
      const result = await Promise.allSettled(pictures.map(fileToAttachedImage));
      if (thread?.forgotten) return;
      const loaded = result.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []));
      if (loaded.length) setImages((current) => [...current, ...loaded]);
      if (loaded.length < pictures.length)
        setError((current) => [current, 'Could not read an image.'].filter(Boolean).join(' '));
    } finally {
      setReading((current) => current - 1);
    }
  }
  function clear() {
    if (files.length) setFiles([]);
    if (images.length) setImages([]);
    setError('');
  }
  function restore(options?: SendMessageOptions) {
    if (options?.files?.length) setFiles((current) => [...(options.files ?? []), ...current]);
    if (options?.images?.length) setImages((current) => [...(options.images ?? []), ...current]);
  }
  return {
    disabled,
    hasFiles,
    reading,
    options,
    add,
    clear,
    restore,
    error,
    setError,
    drag,
    removeFile: (index: number) => setFiles((list) => list.filter((_, at) => at !== index)),
    removeImage: (id: string) => setImages((list) => list.filter((item) => item.id !== id)),
    dropZone: {
      onPaste(event: ClipboardEvent<HTMLFormElement>) {
        if (disabled) return;
        const batch = clipboardFiles(event.clipboardData);
        if (!batch.length) return;
        if (!event.clipboardData.getData?.('text/plain')) event.preventDefault();
        void add(batch);
      },
      onDragOver(event: DragEvent<HTMLFormElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        setDrag(!disabled);
      },
      onDragLeave(event: DragEvent<HTMLFormElement>) {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setDrag(false);
      },
      onDrop(event: DragEvent<HTMLFormElement>) {
        setDrag(false);
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        void add(Array.from(event.dataTransfer.files));
      },
    },
  };
}

type Uploads = ReturnType<typeof useChatAttachments>;

export function AttachFiles({ uploads }: { uploads: Uploads }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        hidden
        type="file"
        multiple
        aria-label="Select files"
        disabled={uploads.disabled}
        ref={picker}
        accept={CHAT_ATTACHMENT_ACCEPT}
        onChange={(event) => {
          const batch = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          void uploads.add(batch);
        }}
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Attach files"
            disabled={uploads.disabled}
            className={styles.attach}
            onClick={() => picker.current?.click()}
          >
            <Paperclip size={17} />
          </button>
        </TooltipTrigger>
        <TooltipContent>Attach files to message</TooltipContent>
      </Tooltip>
    </>
  );
}

function Preview({ image }: { image: ChatMessageImage }) {
  const src = useMaterialImageSrc(image);
  return src ? (
    <Image
      alt="Attached image"
      className={styles.image}
      width={112}
      height={112}
      unoptimized
      src={src}
    />
  ) : (
    <ImageIcon aria-label="Attached image" size={18} />
  );
}

export function SentAttachments({ message }: { message: ChatMessage }) {
  if (!message.images?.length && !message.files?.length) return null;
  return (
    <ul className={styles.sent} aria-label="Message attachments">
      {message.images?.map((image) => (
        <li key={image.id}>
          <Preview image={image} />
        </li>
      ))}
      {message.files?.map((file) => (
        <li key={file.id} title={file.name} className={styles.file}>
          <FileText size={16} data-tone="blue" />
          <span>{file.name}</span>
        </li>
      ))}
    </ul>
  );
}

export function AttachmentTray({ uploads }: { uploads: Uploads }) {
  if (!uploads.hasFiles && !uploads.reading && !uploads.error) return null;
  const { files, images } = uploads.options;
  return (
    <section aria-label="Attachments" className={styles.tray}>
      {files.map((file, index) => (
        <div className={styles.file} key={`${file.name}-${index}`} title={file.name}>
          <FileText size={16} data-tone="blue" />
          <span>{file.name}</span>
          <button
            type="button"
            disabled={uploads.disabled}
            aria-label={`Remove ${file.name}`}
            onClick={() => uploads.removeFile(index)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {images.map((image, index) => (
        <div className={styles.file} key={image.id}>
          <Image
            alt="Attached image"
            className={styles.thumbnail}
            width={34}
            height={34}
            unoptimized
            src={image.preview}
          />
          <button
            type="button"
            disabled={uploads.disabled}
            aria-label={`Remove image ${index + 1}`}
            onClick={() => uploads.removeImage(image.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {uploads.reading > 0 && (
        <output aria-label="Reading images">
          <LoaderCircle className={styles.loading} size={16} />
        </output>
      )}
      {uploads.error && (
        <p role="alert">
          {uploads.error}
          <button
            type="button"
            aria-label="Dismiss attachment error"
            onClick={() => uploads.setError('')}
          >
            <X size={14} />
          </button>
        </p>
      )}
    </section>
  );
}
