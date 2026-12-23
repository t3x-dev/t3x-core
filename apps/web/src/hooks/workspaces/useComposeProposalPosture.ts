import { useViewPreference } from '@/hooks/shared/useViewPreference';

/** The generation posture the Compose assistant uses, remembered per Workspace. */
export function useComposeProposalPosture(workspaceId: string) {
  const { value, select } = useViewPreference({
    key: `t3x-compose-posture:${workspaceId}`,
    options: ['source_only', 'guided', 'recommend'],
    defaultValue: 'guided',
  });
  return { posture: value, setPosture: select };
}
