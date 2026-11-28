/**
 * Applies SQL migrations. With DATABASE_URL → Supabase/Postgres (no local shim). Without → local PGlite dir.
 * Usage: npm run db:migrate
 */
import { createPgliteDriver, createPostgresDriver } from "../src/lib/db/drivers";
import { runMigrations } from "../src/lib/db/migrate";

async function main() {
  const url = process.env.DATABASE_URL;
  const driver = url
    ? await createPostgresDriver(url)
    : await createPgliteDriver(process.env.PGLITE_DIR ?? ".data/pglite");
  const ran = await runMigrations(driver, { localShim: !url });
  console.log(ran.length ? `Applied: ${ran.join(", ")}` : "Database is up to date");
  await driver.close();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
