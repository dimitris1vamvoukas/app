/**
 * Seeds demo data into the LOCAL PGlite database only (refuses to run against DATABASE_URL).
 * Usage: npm run db:seed
 */
import { createPgliteDriver } from "../src/lib/db/drivers";
import { runMigrations } from "../src/lib/db/migrate";
import { Database } from "../src/lib/db/database";
import { seed, SEED } from "./seed-data";

async function main() {
  if (process.env.DATABASE_URL) throw new Error("Refusing to seed a remote database");
  const driver = await createPgliteDriver(process.env.PGLITE_DIR ?? ".data/pglite");
  await runMigrations(driver, { localShim: true });
  const ids = await seed(new Database(driver));
  console.log("Seeded", ids);
  console.log(`Log in as ${SEED.companyA.email} / ${SEED.companyA.password}`);
  await driver.close();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
