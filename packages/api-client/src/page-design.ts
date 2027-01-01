import { z } from 'zod';

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);

/** One design, filled from the version asked for. */
export const PageDesignViewSchema = z.object({
  digest,
  created_by: z.string(),
  created_at: z.string(),
  approved_at: z.string().nullable(),
  /** One HTML file without scripts. Null when this version cannot be drawn with the design. */
  page: z.string().nullable(),
  /** The same page with names, words and links behind each value, for people in the project only. */
  checked_page: z.string().nullable(),
  /** The finished page, read back and compared with the version. Null when it could not be. */
  check: z
    .object({
      total: z.number().int(),
      matched: z.number().int(),
      different: z.array(
        z.object({
          place: z.array(z.string()),
          shown: z.string().nullable(),
          approved: z.string().nullable(),
        })
      ),
      /** The links behind the values, each followed to what stands there. For people in the project. */
      links: z
        .object({
          total: z.number().int(),
          matched: z.number().int(),
          different: z.array(z.object({ place: z.array(z.string()), href: z.string() })),
        })
        .nullable()
        .default(null),
    })
    .nullable()
    // An API from before this check does not send it.
    .default(null),
  /** Fields the design asks for that this version does not have. */
  missing: z.array(z.string()),
  /** Fields of this version that the design leaves out. */
  not_shown: z.array(z.string()),
});
export type PageDesignView = z.infer<typeof PageDesignViewSchema>;

export const PageDesignsSchema = z.object({
  approved: PageDesignViewSchema.nullable(),
  /** Only people who can edit the project see a design that still waits. */
  proposed: PageDesignViewSchema.nullable(),
});
export type PageDesigns = z.infer<typeof PageDesignsSchema>;

export const ProposedPageDesignSchema = PageDesignViewSchema.pick({
  digest: true,
  not_shown: true,
}).extend({
  /** The words of the filled page, so that its author can check them. */
  text: z.string(),
  /** Where a person looks at the design. The URL needs a configured Web origin. */
  share_path: z.string().optional(),
  share_url: z.string().optional(),
});
export type ProposedPageDesign = z.infer<typeof ProposedPageDesignSchema>;
