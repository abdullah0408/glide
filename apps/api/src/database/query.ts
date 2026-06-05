import type { QueryResultRow } from "pg";
import { pool } from "./pool.js";

export type QueryExecutor = <T extends QueryResultRow>(
  text: string,
  params?: unknown[],
) => Promise<T[]>;

export async function query<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}

export async function withTransaction<T>(
  fn: (query: QueryExecutor) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  const transactionQuery: QueryExecutor = async (text, params = []) => {
    const result = await client.query(text, params);
    return result.rows;
  };

  try {
    await client.query("BEGIN");
    const result = await fn(transactionQuery);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Keep the original transaction error as the failure the caller sees.
    }
    throw error;
  } finally {
    client.release();
  }
}
