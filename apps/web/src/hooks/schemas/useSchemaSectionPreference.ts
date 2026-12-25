import { useEffect } from 'react';
import { schemaSection, schemaSections } from '@/domain/schemas/schemaSections';
import { useViewPreference } from '@/hooks/shared/useViewPreference';

export function useSchemaSectionPreference(
  projectId: string,
  params: Pick<URLSearchParams, 'get'>
) {
  const tab = params.get('schemaTab');
  const requested = tab
    ? schemaSection(tab)
    : params.get('ruleField')
      ? 'Rules'
      : params.get('definitionField') || params.get('schemaField') || params.get('schemaTools')
        ? 'Structure'
        : undefined;
  const preference = useViewPreference({
    key: 't3x.schema.section',
    scope: { projectId },
    options: schemaSections,
    defaultValue: 'Structure',
    initialValue: requested,
  });
  const { show } = preference;
  useEffect(() => {
    show(requested);
  }, [requested, show]);
  return { ...preference, requested };
}
