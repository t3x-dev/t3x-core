import {
  BookOpen,
  Boxes,
  CirclePlay,
  ClipboardCheck,
  Compass,
  Files,
  History,
  type LucideIcon,
  MessageSquare,
  Settings,
  Users,
} from 'lucide-react';
import { SchemaMark } from '@/components/icons/SchemaMark';
import type { ProjectTabId } from './projectTabModel';

/** Each icon says what the page holds. None of them is also the sign of a result. */
export const tabIcons: Record<ProjectTabId, LucideIcon> = {
  state: Files,
  schemas: SchemaMark,
  discover: Compass,
  browse: BookOpen,
  workspaces: Boxes,
  'workspace-shell': MessageSquare,
  reviews: ClipboardCheck,
  checks: CirclePlay,
  history: History,
  community: Users,
  settings: Settings,
};
