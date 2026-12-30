import type { ExploreTopic } from '@t3x-dev/api-client';

/**
 * What the T3X editors say about the T3X templates. Every strength must be true of the template
 * itself: its rules, its example or its README. Change both together.
 */
export const templateEditorial: Record<
  string,
  { topic: ExploreTopic; choice?: true; strengths: readonly [string, ...string[]] }
> = {
  't3x/trip-plan': {
    topic: 'life',
    choice: true,
    strengths: [
      'The two biggest days already have a rain plan',
      'Every booking shows whether it is done',
      'The spending limit sits beside every cost',
    ],
  },
  't3x/weekly-meeting': {
    topic: 'work',
    choice: true,
    strengths: [
      'No action without an owner and a date',
      'Last week’s decisions stay one step away',
      'Open questions carry over to the next week',
    ],
  },
  't3x/agent-skill': {
    topic: 'ai',
    choice: true,
    strengths: [
      'It asks a person before it publishes',
      'It knows which requests are not its job',
      'Two test prompts show whether it works',
    ],
  },
  't3x/product-plan': {
    topic: 'work',
    strengths: [
      'No requirement without a test anyone can check',
      'It says what would stop the launch',
      'What you left out is written down too',
    ],
  },
  't3x/docker-compose': {
    topic: 'infrastructure',
    strengths: [
      'The website waits until its database answers',
      'The password never gets written down here',
      'The server version holds only what differs',
    ],
  },
  't3x/kubernetes-app': {
    topic: 'infrastructure',
    strengths: [
      'An update never takes both copies away',
      'It never runs as the all-powerful user',
      'Memory has a limit from the first day',
    ],
  },
};
