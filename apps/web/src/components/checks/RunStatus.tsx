import {
  CheckCircle2,
  CircleDashed,
  CircleMinus,
  Clock3,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { resultLabel } from '@/domain/project/runRecords';
import styles from './RunStatus.module.css';

export function RunStatus({ status, label }: { status: string; label?: string }) {
  const failed = ['failed', 'blocked', 'error'].includes(status);
  const warning = ['warning', 'stale', 'timed_out', 'environment_required'].includes(status);
  const active = ['running', 'pending'].includes(status);
  const Icon =
    status === 'passed'
      ? CheckCircle2
      : failed
        ? XCircle
        : warning
          ? TriangleAlert
          : active
            ? Clock3
            : status === 'not_applicable'
              ? CircleMinus
              : CircleDashed;
  return (
    <span
      className={styles.status}
      data-result={failed ? 'failed' : warning ? 'warning' : active ? 'active' : status}
    >
      <Icon size={15} aria-hidden="true" />
      {label ?? resultLabel(status)}
    </span>
  );
}
