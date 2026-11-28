import type { Driver, Queryable } from "./types";

export async function createPgliteDriver(dataDir?: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(dataDir, { recursive: true });
  }
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  return {
    kind: "pglite",
    async transaction(fn) {
      return pg.transaction(async (tx) => {
        const q: Queryable = {
          async query<T>(text: string, params: unknown[] = []) {
            const res = await tx.query(text, params);
            return res.rows as T[];
          },
        };
        return fn(q);
      });
    },
    async exec(sql) {
      await pg.exec(sql);
    },
    async close() {
      await pg.close();
    },
  };
}

export async function createPostgresDriver(url: string): Promise<Driver> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 5, prepare: false, idle_timeout: 20, connect_timeout: 10 });
  return {
    kind: "postgres",
    async transaction(fn) {
      return sql.begin(async (tx) => {
        const q: Queryable = {
          async query<T>(text: string, params: unknown[] = []) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- driver param typing
            const rows = await tx.unsafe(text, params as any[]);
            return rows as unknown as T[];
          },
        };
        return fn(q);
      }) as Promise<never>;
    },
    async exec(text) {
      await sql.unsafe(text);
    },
    async close() {
      await sql.end();
    },
  };
}
