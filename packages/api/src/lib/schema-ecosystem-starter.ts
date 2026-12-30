import type { NodeSchema, YSchemaModuleArtifactV2 } from '@t3x-dev/yschema';

/** Repository-authored starters. Tags are discovery hints, never execution capabilities. */
export type Starter = YSchemaModuleArtifactV2 & {
  license: 'Apache-2.0';
  readme: string;
  starter: Record<string, unknown>;
};

export function starter(
  slug: string,
  title: string,
  description: string,
  tags: string[],
  nodes: Record<string, NodeSchema>,
  sample: Record<string, unknown>,
  readme: string
): Starter {
  return {
    apiVersion: 't3x.dev/yschema-module/v2',
    canonicalName: `t3x/${slug}`,
    version: '1.0.0',
    title,
    description,
    status: 'published',
    source: 'official',
    license: 'Apache-2.0',
    tags,
    compatibility: { yschema: ['0.1'] },
    provides: [{ capability: `t3x.starter.${slug}`, version: 1 }],
    imports: [],
    contribution: { nodes },
    starter: sample,
    readme,
  };
}
