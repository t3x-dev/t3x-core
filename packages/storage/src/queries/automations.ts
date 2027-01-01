import { and, eq, isNull, or } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projects } from '../schema';
import { webhooks } from '../schema-trees';
import { type ListProjectsOptions, projectConditions } from './projects';
import { rowToWebhook, type WebhookOutput } from './webhooks';

export interface Automations {
  projects: { project_id: string; name: string }[];
  webhooks: WebhookOutput[];
}

/** Every webhook in the projects this caller may list. No authority means the local server. */
export async function listAutomations(
  db: AnyDB,
  options: Pick<ListProjectsOptions, 'authority'>
): Promise<Automations> {
  const visible = and(...projectConditions(options));
  const webhookRows = await db
    .select({ row: webhooks, name: projects.name })
    .from(webhooks)
    .leftJoin(projects, eq(webhooks.projectId, projects.projectId))
    // A webhook without a project belongs to the whole server, so only that server lists it.
    .where(options.authority ? visible : or(isNull(webhooks.projectId), visible))
    .orderBy(webhooks.createdAt, webhooks.webhookId);
  const names = new Map<string, string>();
  for (const { row, name } of webhookRows)
    if (row.projectId && name) names.set(row.projectId, name);
  return {
    projects: [...names].map(([project_id, name]) => ({ project_id, name })),
    webhooks: webhookRows.map(({ row }) => rowToWebhook(row)),
  };
}
