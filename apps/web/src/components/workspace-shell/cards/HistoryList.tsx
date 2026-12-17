import { ArrowUpRight } from 'lucide-react';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './HistoryList.module.css';

type Mark = Pick<Tool, 'icon' | 'tone'>;
interface Link {
  id: string;
  label: string;
}

export interface HistoryItem extends Mark {
  id: string;
  title: string;
  time: string;
  context: string;
  summary: string;
  links: Link[];
}

interface HistoryProps extends Mark {
  title: string;
  subject: string;
  items: HistoryItem[];
  related?: Link;
  onOpen: (id: string) => void;
}

export function HistoryList({
  title,
  subject,
  icon: Icon,
  tone,
  items,
  related,
  onOpen,
}: HistoryProps) {
  const reading = useReadingPosition();

  function link({ id, label }: Link) {
    return (
      <button type="button" key={id} onClick={() => onOpen(id)}>
        {label}
        <ArrowUpRight size={14} />
      </button>
    );
  }

  return (
    <ToolCard>
      <div className={styles.reading} ref={reading}>
        <div>
          <header>
            <h2>
              <Icon size={21} data-tone={tone} />
              {title}
            </h2>
            {related && link(related)}
            <p>{subject}</p>
          </header>
          {items.map((item) => (
            <article key={item.id} aria-label={item.title}>
              <item.icon size={18} data-tone={item.tone} />
              <div>
                <div className={styles.heading}>
                  <h3>{item.title}</h3>
                  <span>{item.time}</span>
                </div>
                <p className={styles.context}>{item.context}</p>
                <p>{item.summary}</p>
                <div className={styles.links}>{item.links.map(link)}</div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </ToolCard>
  );
}
