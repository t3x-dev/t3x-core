import { JsonBlock } from '@/components/shared/JsonView';
import { findingText } from '@/domain/project/runFindings';

export function FindingValue({ value }: { value: unknown }) {
  if (value === undefined || (typeof value === 'string' && value)) {
    return <pre>{findingText(value)}</pre>;
  }
  return <JsonBlock text={findingText(value)} />;
}
