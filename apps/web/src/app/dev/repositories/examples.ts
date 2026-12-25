import type { RepositoryIconSelection } from '@t3x-dev/api-client';
import type { ProjectSummary } from '@/store/projectStore';

export type Entry = Pick<
  ProjectSummary,
  | 'id'
  | 'name'
  | 'description'
  | 'updatedAt'
  | 'visibility'
  | 'commitsCount'
  | 'branchesCount'
  | 'repositoryProfile'
  | 'canonical_path'
>;

export function example(
  name: string,
  description = '',
  key: RepositoryIconSelection['key'] = 'repository',
  color: RepositoryIconSelection['color'] = 'sky',
  tags: string[] = [],
  visibility: Entry['visibility'] = 'private',
  updatedAt = 'just now',
  commitsCount = 0,
  branchesCount = 1
): Entry {
  return {
    name,
    id: name,
    description,
    updatedAt,
    visibility,
    commitsCount,
    branchesCount,
    repositoryProfile: { icon: { key, color }, tags, readme: '' },
  };
}

export const examples = [
  example(
    'design-tokens',
    'Shared colors, spacing and typography for the T3X web app.',
    'layers',
    'violet',
    ['design', 'web'],
    'public',
    '2h ago',
    128,
    4
  ),
  example(
    'release-train',
    'Package versions, release gates and publishing order.',
    'workflow',
    'sky',
    ['release', 'automation'],
    'private',
    '5h ago',
    64,
    3
  ),
  example(
    'field-notes',
    'Interview notes and findings from the winter usability study.',
    'book',
    'amber',
    ['research'],
    'private',
    '1d ago',
    24,
    2
  ),
  example(
    'checklist-engine',
    'Reusable rules for onboarding and review checklists.',
    'checklist',
    'teal',
    ['workflow', 'rules'],
    'public',
    '2d ago',
    86,
    5
  ),
  example(
    'schema-registry',
    'Versioned definitions for projects, members and permissions.',
    'braces',
    'rose',
    ['schema', 'api'],
    'private',
    '3d ago',
    205,
    7
  ),
  example(
    'editorial-calendar',
    'Stories, authors and publication dates for the team blog.',
    'chart',
    'sky',
    ['content'],
    'unlisted',
    '4d ago',
    32,
    1
  ),
  example(
    'volunteer-check-in',
    'Shift assignments and check-in records for the annual meetup.',
    'database',
    'teal',
    ['events'],
    'private',
    '6d ago',
    43,
    2
  ),
  example('workspace-experiments', '', 'flask', 'violet', [], 'private', 'Dec 12', 8, 1),
  example(
    'runner-presets',
    'Execution profiles for local and hosted runs.',
    'terminal',
    'slate',
    ['automation'],
    'public',
    'Dec 9',
    91,
    3
  ),
  example(
    '入门指南',
    '从创建第一个仓库到提交一次修改。',
    'book',
    'amber',
    ['docs'],
    'public',
    'Dec 5',
    15,
    1
  ),
  example(
    'service-map',
    'Dependencies and ownership across the application.',
    'network',
    'sky',
    ['api'],
    'private',
    'Nov 28',
    45,
    2
  ),
  example(
    'asset-library',
    'Source files, license notes and export settings.',
    'boxes',
    'rose',
    ['design'],
    'private',
    'Nov 24',
    38,
    2
  ),
  example(
    'public-examples',
    'Small datasets for the quickstart guide.',
    'globe',
    'teal',
    ['docs'],
    'public',
    'Nov 20',
    12,
    2
  ),
  example(
    'deployment-configuration-staging-and-production',
    'Environment overrides.',
    'cloud',
    'sky',
    ['release'],
    'private',
    'Nov 12',
    56,
    3
  ),
  example('sandbox', '', 'flask', 'amber', [], 'private', 'Nov 1'),
];

export const exampleRecents = [
  'checklist-engine',
  'design-tokens',
  'editorial-calendar',
  'runner-presets',
  'schema-registry',
];
