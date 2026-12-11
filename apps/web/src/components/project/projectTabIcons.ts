import {
  BookOpen,
  Boxes,
  Braces,
  CheckCircle2,
  Compass,
  Database,
  GitPullRequest,
  History,
  LayoutGrid,
  type LucideIcon,
  Settings,
} from 'lucide-react';
import type { ProjectTabId } from './projectTabModel';

export const tabIcons: Record<ProjectTabId, LucideIcon> = {
  state: Database,
  schemas: Braces,
  discover: Compass,
  browse: BookOpen,
  workspaces: Boxes,
  reviews: GitPullRequest,
  checks: CheckCircle2,
  history: History,
  community: LayoutGrid,
  settings: Settings,
};
