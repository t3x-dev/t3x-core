import * as z from 'zod';

export const REPOSITORY_README_MAX_BYTES = 128 * 1024;
export const REPOSITORY_TAGS_MAX_COUNT = 32;
export const REPOSITORY_TAG_MAX_LENGTH = 64;

export const RepositoryReadmeSchema = z
  .string()
  .refine(
    (value) => new TextEncoder().encode(value).byteLength <= REPOSITORY_README_MAX_BYTES,
    'README must be at most 128 KiB of UTF-8 text.'
  )
  .describe('Markdown, at most 128 KiB UTF-8. An empty string clears the README.');

// Normalize before checking limits; preserve case and first occurrence order.
export const RepositoryTagsSchema = z
  .array(z.string())
  .transform((tags) => {
    const seen = new Set<string>();
    return tags.flatMap((value) => {
      const tag = value.trim();
      const key = tag.toLowerCase();
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [tag];
    });
  })
  .pipe(
    z
      .array(
        z
          .string()
          .refine(
            (tag) => Array.from(tag).length <= REPOSITORY_TAG_MAX_LENGTH,
            'Each tag must be at most 64 characters.'
          )
      )
      .max(REPOSITORY_TAGS_MAX_COUNT, 'Use at most 32 tags.')
  )
  .describe(
    'At most 32 tags of 64 Unicode characters after trimming. Blanks and case-insensitive duplicates are ignored; the first spelling and order are preserved. An empty array clears tags.'
  );

export const RepositoryIconKeySchema = z.enum([
  'flask',
  'repository',
  'database',
  'workflow',
  'boxes',
  'braces',
  'code',
  'book',
  'shield',
  'branch',
  'pull-request',
  'layers',
  'network',
  'package',
  'terminal',
  'chip',
  'chart',
  'bot',
  'cloud',
  'globe',
  'lock',
  'bolt',
  'tools',
  'checklist',
  // The ready-made logos. The keys above stay valid for repositories that already use them.
  'logo-move',
  'logo-layers',
  'logo-steps',
  'logo-orbit',
  'logo-petals',
  'logo-cube',
  'logo-shift',
  'logo-fold',
  'logo-pair',
  'logo-bands',
  'logo-peak',
  'logo-points',
]);
export const RepositoryIconColorSchema = z.enum([
  'violet',
  'teal',
  'sky',
  'amber',
  'rose',
  'slate',
  'stone',
]);

// Readers accept new catalog identifiers so older clients can still display the repository.
export const RepositoryIconSchema = z.object({
  key: z.string(),
  color: z.string(),
  image: z.string().optional().describe('API path of the uploaded logo, below /v1.'),
});
export const RepositoryIconSelectionSchema = z.strictObject({
  key: RepositoryIconKeySchema,
  color: RepositoryIconColorSchema,
});
export type RepositoryIcon = z.infer<typeof RepositoryIconSchema>;
export type RepositoryIconSelection = z.infer<typeof RepositoryIconSelectionSchema>;

/** Current project information; never resolved from a branch or Commit. */
export const RepositoryProfileSchema = z.object({
  readme: RepositoryReadmeSchema,
  tags: RepositoryTagsSchema,
  icon: RepositoryIconSchema.nullable().optional(),
});
export const RepositoryProfilePatchSchema = RepositoryProfileSchema.partial()
  .extend({
    icon: RepositoryIconSelectionSchema.nullable().optional().describe('Null resets the icon.'),
  })
  .strict()
  .describe(
    'Only supplied fields change. Omitted fields are preserved atomically. Does not create a Commit or advance a branch.'
  );
export type RepositoryProfile = z.infer<typeof RepositoryProfileSchema>;
export type RepositoryProfilePatch = z.input<typeof RepositoryProfilePatchSchema>;

/** Only called on creation, after the existing name contract has confirmed the name. */
export function initialRepositoryReadme(name: string, description?: unknown): string {
  const body = typeof description === 'string' ? description.trim() : '';
  return `# ${name}${body ? `\n\n${body}` : ''}\n`;
}
