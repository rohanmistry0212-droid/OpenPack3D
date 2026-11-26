import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  kind: "postgres" | "pglite";
  close(): Promise<void>;
}

const here = dirname(fileURLToPath(import.meta.url));
/** Migrations live next to the sources in dev (../../drizzle) and next to dist in production. */
export const migrationsFolder =
  process.env.MIGRATIONS_DIR ?? join(here, here.endsWith("dist") ? "../drizzle" : "../../drizzle");

/**
 * PostgreSQL when DATABASE_URL is set (production), otherwise embedded PGlite (a real Postgres
 * compiled to WASM) persisted to disk – zero-setup development and small self-hosted installs.
 * `pgliteDir: "memory://"` gives an in-memory database for tests.
 */
export async function openDatabase(opts: {
  databaseUrl?: string;
  pgliteDir: string;
}): Promise<Database> {
  if (opts.databaseUrl) {
    const client = postgres(opts.databaseUrl, { max: 10, onnotice: () => undefined });
    const db = drizzlePostgres(client, { schema });
    await migratePostgres(db, { migrationsFolder });
    return { db: db as unknown as Db, kind: "postgres", close: () => client.end() };
  }
  if (!opts.pgliteDir.startsWith("memory://")) mkdirSync(opts.pgliteDir, { recursive: true });
  const client = new PGlite(opts.pgliteDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  return { db: db as unknown as Db, kind: "pglite", close: () => client.close() };
}

export { schema };
