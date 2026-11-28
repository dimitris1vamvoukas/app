import { createPgliteDriver } from "@/lib/db/drivers";
import { runMigrations } from "@/lib/db/migrate";
import { Database } from "@/lib/db/database";
import { seed } from "../../../scripts/seed-data";

/** Fresh in-memory database with migrations + seed applied. */
export async function testDb() {
  const driver = await createPgliteDriver();
  await runMigrations(driver, { localShim: true });
  const database = new Database(driver);
  const ids = await seed(database);
  return { db: database, ids };
}
