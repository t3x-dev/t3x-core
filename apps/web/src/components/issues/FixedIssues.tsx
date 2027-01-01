import { ItemList, ItemRow } from '@/components/page/PageLayout';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import {
  fixedIssueNumbers,
  issueHref,
  issueStatus,
  issuesToFix,
  placeName,
} from '@/domain/project/issues';
import { useProjectIssues, useProjectNumber } from '@/hooks/projects/useProjectIssues';
import styles from './Issues.module.css';

function IssueRow({
  projectId,
  repositoryPath,
  number,
}: {
  projectId: string;
  repositoryPath: string;
  number: number;
}) {
  const { data } = useProjectNumber(projectId, String(number));
  // The number of a pull request, or of nothing, closes no issue.
  if (!data || !('issue' in data)) return null;
  return (
    <ItemRow
      name={`Issue #${number}`}
      value={data.issue.title}
      status={issueStatus(data.issue.status)}
      href={issueHref(repositoryPath, number)}
    />
  );
}

/** The issues that the merge closes, from the words "Fixes #5". */
export function FixedIssues({
  text,
  ...place
}: {
  text: string;
  projectId: string;
  repositoryPath: string;
}) {
  const numbers = fixedIssueNumbers(text).slice(0, 10);
  if (!numbers.length) return null;
  return (
    <div className={styles.fixed}>
      <ItemList label="Issues that this fixes">
        {numbers.map((number) => (
          <IssueRow key={number} {...place} number={number} />
        ))}
      </ItemList>
    </div>
  );
}

/** Picks an open issue. The choice becomes words in the description, so people can change it. */
export function IssueToFix({
  projectId,
  description,
  changedPaths,
  disabled,
  onPick,
}: {
  projectId: string;
  description: string;
  changedPaths: readonly string[];
  disabled?: boolean;
  onPick: (number: number) => void;
}) {
  const { data } = useProjectIssues(projectId, 'open');
  const written = fixedIssueNumbers(description);
  const open = issuesToFix(data?.issues ?? [], changedPaths).filter(
    ({ issue }) => !written.includes(issue.number)
  );
  if (!open.length) return null;
  return (
    <div>
      <span>
        Fixes an issue <small>Optional</small>
      </span>
      <Select value="" disabled={disabled} onValueChange={(number) => onPick(Number(number))}>
        <SelectTrigger aria-label="Fixes an issue" className="w-full">
          {open[0]?.changedHere && open[0].issue.about
            ? `#${open[0].issue.number} · ${placeName(open[0].issue.about.path)}`
            : 'Select issue'}
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          {open.map(({ issue, changedHere }) => (
            <SelectItem key={issue.number} value={String(issue.number)}>
              #{issue.number} {issue.title}
              {changedHere && issue.about && ` · ${placeName(issue.about.path)}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
