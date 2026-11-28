// Each e2e run starts from an empty local database and storage directory.
import { rmSync } from "node:fs";
for (const dir of [".data/e2e-db", ".data/e2e-storage"]) rmSync(dir, { recursive: true, force: true });
