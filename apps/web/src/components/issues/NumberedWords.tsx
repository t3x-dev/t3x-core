import Link from 'next/link';
import { issueHref, numberedWords } from '@/domain/project/issues';
import styles from './Issues.module.css';

/** A text a person wrote. "#5" opens the issue or the pull request with that number. */
export function NumberedWords({ text, repositoryPath }: { text: string; repositoryPath?: string }) {
  if (!repositoryPath) return text;
  return numberedWords(text).map((part, index) =>
    part.number ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: a part of a text is its position
      <Link
        key={index}
        className={styles.numbered}
        prefetch={false}
        href={issueHref(repositoryPath, part.number)}
      >
        {part.text}
      </Link>
    ) : (
      part.text
    )
  );
}
