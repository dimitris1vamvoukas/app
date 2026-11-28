import "server-only";
import { env } from "@/lib/env";
import { createPgliteDriver, createPostgresDriver } from "./drivers";
import { runMigrations } from "./migrate";
import { Database } from "./database";

const g = globalThis as unknown as { __mqDb?: Promise<Database> };

/** Process-wide database. Supabase Postgres when DATABASE_URL is set, otherwise a local PGlite directory. */
export function db(): Promise<Database> {
  if (!g.__mqDb) {
    g.__mqDb = (async () => {
      const e = env();
      if (e.DATABASE_URL) return new Database(await createPostgresDriver(e.DATABASE_URL));
      if (process.env.VERCEL) {
        throw new Error(
          "DATABASE_URL is required on Vercel (the local PGlite database is for development and tests only)",
        );
      }
      const driver = await createPgliteDriver(e.PGLITE_DIR ?? ".data/pglite");
      await runMigrations(driver, { localShim: true });
      return new Database(driver);
    })();
    g.__mqDb.catch(() => {
      g.__mqDb = undefined;
    });
  }
  return g.__mqDb;
}

export { Database } from "./database";
export type { Queryable } from "./types";
