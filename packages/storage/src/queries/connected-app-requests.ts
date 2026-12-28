import { and, desc, eq, gte, isNull, lte, max, sql, sum } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { apiKeys, connectedAppRequests, repositoryAgentDelegations } from '../schema-trees';

export interface ConnectedAppUsage {
  key_id: string;
  /** The name its owner gave the key. Null once the key is gone. */
  name: string | null;
  /** The app that asked for access, when it connected through sign-in. */
  client_id: string | null;
  project_id: string | null;
  requests: number;
  last_day: string;
}

const utcDay = (date: Date) => date.toISOString().slice(0, 10);

/** Add one request to today's count for a connected app. */
export async function countConnectedAppRequest(
  db: AnyDB,
  input: { key_id: string; user_id: string | null; project_id: string | null; at?: Date }
): Promise<void> {
  await db
    .insert(connectedAppRequests)
    .values({
      keyId: input.key_id,
      day: utcDay(input.at ?? new Date()),
      userId: input.user_id,
      projectId: input.project_id,
      requests: 1,
    })
    .onConflictDoUpdate({
      target: [connectedAppRequests.keyId, connectedAppRequests.day],
      set: { requests: sql`${connectedAppRequests.requests} + 1` },
    });
}

/** Requests from each connected app, busiest first. Both days are included. */
export async function getConnectedAppUsage(
  db: AnyDB,
  options: { user_id: string | null; from: Date; to: Date }
): Promise<ConnectedAppUsage[]> {
  const requests = sum(connectedAppRequests.requests);
  const rows = await db
    .select({
      key_id: connectedAppRequests.keyId,
      name: apiKeys.name,
      client_id: repositoryAgentDelegations.clientId,
      project_id: connectedAppRequests.projectId,
      requests,
      last_day: max(connectedAppRequests.day),
    })
    .from(connectedAppRequests)
    .leftJoin(apiKeys, eq(apiKeys.id, connectedAppRequests.keyId))
    .leftJoin(
      repositoryAgentDelegations,
      eq(repositoryAgentDelegations.keyId, connectedAppRequests.keyId)
    )
    .where(
      and(
        options.user_id === null
          ? isNull(connectedAppRequests.userId)
          : eq(connectedAppRequests.userId, options.user_id),
        gte(connectedAppRequests.day, utcDay(options.from)),
        lte(connectedAppRequests.day, utcDay(options.to))
      )
    )
    .groupBy(
      connectedAppRequests.keyId,
      apiKeys.name,
      repositoryAgentDelegations.clientId,
      connectedAppRequests.projectId
    )
    .orderBy(desc(requests), connectedAppRequests.keyId);
  return rows.map((row) => ({
    ...row,
    requests: Number(row.requests),
    last_day: String(row.last_day),
  }));
}
