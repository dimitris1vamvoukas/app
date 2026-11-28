import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Driver } from "./types";

const root = () => process.env.MIGRATIONS_ROOT ?? process.cwd();
// turbopack: these paths are only read at runtime in local mode
const join = (...p: string[]) => path.join(/* turbopackIgnore: true */ ...p);

export async function runMigrations(driver: Driver, opts: { localShim: boolean }): Promise<string[]> {
  if (opts.localShim) {
    await driver.exec(await readFile(join(root(), "db/local/shim.sql"), "utf8"));
  }
  await driver.exec(
    "create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const dir = join(root(), "db/migrations");
  const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  const applied = new Set(
    (
      await driver.transaction((tx) =>
        tx.query<{ name: string }>("select name from public.schema_migrations"),
      )
    ).map((r) => r.name),
  );
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(join(dir, file), "utf8");
    await driver.exec(
      `begin;\n${sql}\ninsert into public.schema_migrations(name) values ('${file}');\ncommit;`,
    );
    ran.push(file);
  }
  return ran;
}
