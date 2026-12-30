import * as z from 'zod';
import { PublicRepositorySchema } from './explore.js';
import { RepositoryIconSchema } from './repository-profile.js';

export const EXPLORE_TOPICS = ['life', 'work', 'ai', 'infrastructure'] as const;

const activity = z.strictObject({
  total: z.number().int().nonnegative(),
  /** The last seven days, oldest first. */
  week: z.array(z.number().int().nonnegative()).length(7),
});

/** Something people can open and use from Discover. It never holds values that its owner keeps. */
export const ShowcaseItemSchema = z.strictObject({
  /** The project id, or the name of a T3X template. */
  id: z.string(),
  kind: z.enum(['template', 'project']),
  title: z.string(),
  owner: z.string().nullable(),
  path: z.string(),
  icon: RepositoryIconSchema.nullable(),
  description: z.string(),
  topic: z.enum(EXPLORE_TOPICS).nullable(),
  /** Set for what the T3X editors would start with themselves. */
  choice: z.boolean(),
  /** What this is good at, the best one first. */
  strengths: z.array(z.string()),
  /** What the rules check on every change. Zero without a structure. */
  rules: z.number().int().nonnegative(),
  /** What a person can open: its files, or its sections when it has no files. */
  parts: z.number().int().nonnegative(),
  values: z.number().int().nonnegative(),
  versions: z.number().int().nonnegative(),
  uses: activity,
  likes: activity,
  createdAt: z.string(),
  /** What someone gets when they use it. Null when it cannot be copied. */
  use: PublicRepositorySchema.shape.use,
  /** The finished example that a T3X template starts with. */
  example: z.record(z.string(), z.unknown()).nullable(),
  /** What a project started from, and what its people made different. */
  madeFrom: z
    .strictObject({
      title: z.string(),
      path: z.string(),
      changed: z
        .strictObject({ path: z.array(z.string()), before: z.string(), after: z.string() })
        .nullable(),
      added: z.array(z.string()),
    })
    .nullable(),
});
export const ExploreShowcaseSchema = z.strictObject({ items: z.array(ShowcaseItemSchema) });
export const ExploreLikesSchema = z.strictObject({ ids: z.array(z.string()) });
export const ExploreLikeSchema = z.strictObject({
  liked: z.boolean(),
  likes: z.number().int().nonnegative(),
});
export type ShowcaseItem = z.infer<typeof ShowcaseItemSchema>;
export type ExploreTopic = (typeof EXPLORE_TOPICS)[number];
