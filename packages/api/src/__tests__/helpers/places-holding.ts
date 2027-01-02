import type { setupTestDB } from '../setup';

/** Every column of the whole database that holds these words. */
export async function placesHolding(
  sql: Awaited<ReturnType<typeof setupTestDB>>['sql'],
  words: string
): Promise<string[]> {
  const columns = await sql<{ table_name: string; column_name: string }[]>`
    SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`;
  const places: string[] = [];
  for (const { table_name: table, column_name: column } of columns) {
    const [found] = await sql`
      SELECT 1 FROM ${sql(table)} WHERE strpos(${sql(column)}::text, ${words}) > 0 LIMIT 1`;
    if (found) places.push(`${table}.${column}`);
  }
  return places.sort();
}
