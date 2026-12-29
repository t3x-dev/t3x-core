'use client';

import type { ComponentProps } from 'react';
import { SchemaCatalogExperience } from '@/components/schemas/SchemaCatalogExperience';

export function ProjectSchemasTab(props: ComponentProps<typeof SchemaCatalogExperience>) {
  return <SchemaCatalogExperience key={props.projectId} {...props} />;
}
