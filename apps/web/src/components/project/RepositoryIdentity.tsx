'use client';

import {
  type RepositoryIcon,
  type RepositoryIconSelection,
  RepositoryIconSelectionSchema,
} from '@t3x-dev/api-client';
import {
  BookOpen,
  Bot,
  Boxes,
  Braces,
  ChartNoAxesCombined,
  Cloud,
  Cpu,
  Database,
  FileCodeCorner,
  FlaskConical,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Globe,
  Layers,
  Link2,
  ListChecks,
  LockKeyhole,
  type LucideIcon,
  Network,
  Package,
  ShieldCheck,
  Tag,
  Terminal,
  Workflow,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { isReadyMade, ReadyMadeLogo } from '@/components/art/ReadyMadeLogo';
import { cn } from '@/utils/cn';
import styles from './RepositoryIdentity.module.css';

/** Icons that repositories chose before the ready-made logos. */
const repositoryGlyphs = {
  flask: FlaskConical,
  repository: FolderGit2,
  database: Database,
  workflow: Workflow,
  boxes: Boxes,
  braces: Braces,
  code: FileCodeCorner,
  book: BookOpen,
  shield: ShieldCheck,
  branch: GitBranch,
  'pull-request': GitPullRequest,
  layers: Layers,
  network: Network,
  package: Package,
  terminal: Terminal,
  chip: Cpu,
  chart: ChartNoAxesCombined,
  bot: Bot,
  cloud: Cloud,
  globe: Globe,
  lock: LockKeyhole,
  bolt: Zap,
  tools: Wrench,
  checklist: ListChecks,
} satisfies Partial<Record<RepositoryIconSelection['key'], LucideIcon>>;

export const firstLetter = (name: string) => [...name.trim()][0]?.toLocaleUpperCase() ?? '';

/** The logo or icon its owner picked, or the first letter of its name until then. */
export function RepositoryMark({
  icon,
  name,
  className,
}: {
  icon?: RepositoryIcon | null;
  name?: string;
  className?: string;
}) {
  const [broken, setBroken] = useState<string>();
  const logo = icon?.image === broken ? undefined : icon?.image;
  const selection = icon ? RepositoryIconSelectionSchema.safeParse(icon).data : undefined;
  const ready = selection && isReadyMade(selection.key) ? selection.key : undefined;
  const Icon =
    selection && !isReadyMade(selection.key) ? repositoryGlyphs[selection.key] : FolderGit2;
  const letter = !logo && !selection && name ? firstLetter(name) : undefined;
  return (
    <span
      aria-hidden="true"
      data-letter={letter}
      data-tone={selection?.color ?? 'slate'}
      data-logo={logo ? 'own' : ready ? 'ready' : undefined}
      className={cn(styles.identity, styles.mark, className)}
    >
      {logo ? (
        // biome-ignore lint/performance/noImgElement: already small, and only its readers may load it
        <img src={`/api/v1/${logo}`} alt="" onError={() => setBroken(logo)} />
      ) : ready && selection ? (
        <ReadyMadeLogo logo={ready} color={selection.color} />
      ) : (
        !letter && <Icon size={19} strokeWidth={1.7} />
      )}
    </span>
  );
}

/** The same tile for things that have no icon of their own, such as a Schema. */
export function CatalogMark({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-tone="slate"
      className={cn(styles.identity, styles.mark, className)}
    >
      <Icon size={19} strokeWidth={1.7} />
    </span>
  );
}

export function RepositoryTag({
  name,
  selected,
  onClick,
  onRemove,
  disabled,
}: {
  name: string;
  selected?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const content = (
    <>
      <Tag aria-hidden="true" size={12} />
      <span>{name}</span>
    </>
  );
  if (onClick)
    return (
      <button
        type="button"
        className={styles.tag}
        aria-pressed={selected}
        onClick={onClick}
        disabled={disabled}
      >
        {content}
      </button>
    );
  return (
    <span className={styles.tag} data-repository-tag>
      {content}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove tag ${name}`}
          onClick={onRemove}
          disabled={disabled}
        >
          <X aria-hidden="true" size={12} />
        </button>
      )}
    </span>
  );
}

export const visibilityOptions = [
  { value: 'private', label: 'Private', icon: LockKeyhole },
  { value: 'unlisted', label: 'Unlisted', icon: Link2 },
  { value: 'public', label: 'Public', icon: Globe },
] as const;

export function RepositoryVisibility({ value }: { value: string }) {
  const option = visibilityOptions.find((item) => item.value === value);
  if (!option) return null;
  return (
    <span className={styles.visibility}>
      <option.icon aria-hidden="true" size={12} />
      {option.label}
    </span>
  );
}
