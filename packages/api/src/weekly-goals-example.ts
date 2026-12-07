import project from '../../../examples/official-projects/weekly-goals/project.json';
import {
  publishWeeklyGoals,
  type WeeklyGoalsExampleOptions,
} from '../examples/publish-weekly-goals.mjs';

export type { WeeklyGoalsExampleOptions };

export function initializeWeeklyGoalsExample(options: WeeklyGoalsExampleOptions) {
  return publishWeeklyGoals(options, project);
}
