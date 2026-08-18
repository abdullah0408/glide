import type { DatabaseConfig } from "@glide/config";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index.js";

/** Owns a PostgreSQL pool and its Drizzle client for one process. */
export function createDatabase(config: DatabaseConfig) {
	const pool = new Pool({ connectionString: config.DATABASE_URL });
	const client = drizzle({ client: pool, schema });

	return {
		client,
		async close(): Promise<void> {
			await pool.end();
		},
		async ping(): Promise<void> {
			await client.execute(sql`select 1`);
		},
	};
}

export type Database = ReturnType<typeof createDatabase>;
