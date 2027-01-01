import { z } from 'zod';

// Visitor reading exposes the published field contract. Registry, authoring and provenance
// records inside old manifests can still point at commits or Workspaces in a private source.
const visitorMeaning = {
  synonyms: z.array(z.string()).optional(),
  mentioned: z.array(z.string()).optional(),
};
const visitorLimits = z.object({
  enum: z.array(z.unknown()).optional(),
  const: z.unknown().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  minLength: z.number().optional(),
  maxLength: z.number().optional(),
  maxWords: z.number().optional(),
  pattern: z.string().optional(),
  format: z.string().optional(),
});
const visitorSlot: z.ZodType<Record<string, unknown>> = z.lazy(() =>
  z.object({
    type: z.string().optional(),
    enum: z.array(z.unknown()).optional(),
    const: z.unknown().optional(),
    description: z.string().optional(),
    contentGuidance: z.string().optional(),
    contentKind: z.string().optional(),
    examples: z.array(z.unknown()).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    maxWords: z.number().optional(),
    pattern: z.string().optional(),
    format: z.string().optional(),
    provenanceRequired: z.boolean().optional(),
    gapQuestion: z.string().optional(),
    items: visitorSlot.optional(),
    itemKey: z.string().optional(),
    properties: z.record(z.string(), visitorSlot).optional(),
    requiredProperties: z.array(z.string()).optional(),
    ...visitorMeaning,
    choices: z.record(z.string(), z.string()).optional(),
    warn: visitorLimits.optional(),
  })
);
const visitorNode: z.ZodType<Record<string, unknown>> = z.lazy(() =>
  z.object({
    mode: z.string().optional(),
    required: z.boolean().optional(),
    repeated: z.boolean().optional(),
    description: z.string().optional(),
    contentGuidance: z.string().optional(),
    contentKind: z.string().optional(),
    requiredSlots: z.array(z.string()).optional(),
    ...visitorMeaning,
    warn: z
      .object({
        required: z.boolean().optional(),
        requiredSlots: z.array(z.string()).optional(),
      })
      .optional(),
    value: visitorSlot.optional(),
    slots: z.record(z.string(), visitorSlot).optional(),
    children: z.union([z.literal('any'), z.record(z.string(), visitorNode)]).optional(),
  })
);
export const visitorDefinition = z.object({
  yschema: z.string().optional(),
  name: z.string().optional(),
  version: z.union([z.string(), z.number()]).optional(),
  description: z.string().optional(),
  strict: z.boolean().optional(),
  mode: z.string().optional(),
  nodes: z.record(z.string(), visitorNode).optional(),
  relationTypes: z
    .record(
      z.string(),
      z.object({
        from: z.string(),
        to: z.string(),
        description: z.string().optional(),
        contentGuidance: z.string().optional(),
        acyclic: z.boolean().optional(),
      })
    )
    .optional(),
  rules: z
    .array(
      z.object({
        id: z.string(),
        kind: z.string().optional(),
        relationType: z.string().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        description: z.string().optional(),
        at: z.string().optional(),
        level: z.string().optional(),
        check: z.string().optional(),
        fields: z.array(z.string()).optional(),
        field: z.string().optional(),
        when: z.string().optional(),
        is: z.array(z.unknown()).optional(),
      })
    )
    .optional(),
  functions: z
    .record(
      z.string(),
      z.object({
        says: z.string().optional(),
        takes: z.array(z.string()).optional(),
        check: z.unknown().optional(),
        examples: z.array(z.unknown()).optional(),
      })
    )
    .optional(),
});
export const visitorManifest = z.object({
  apiVersion: z.string().optional(),
  canonicalName: z.string().optional(),
  version: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  license: z.string().optional(),
  readme: z.string().optional(),
  schema: visitorDefinition.optional(),
  contribution: visitorDefinition.optional(),
  registry: z.object({ releaseNotes: z.string().optional() }).optional(),
});
