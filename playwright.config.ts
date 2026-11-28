import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node scripts/e2e-reset.mjs && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PGLITE_DIR: ".data/e2e-db",
      LOCAL_STORAGE_DIR: ".data/e2e-storage",
      APP_URL: `http://localhost:${PORT}`,
      ALLOW_DEV_SECRET: "1",
      E2E: "1",
      RATE_LIMIT_SCALE: "50",
      STRIPE_WEBHOOK_SECRET: "whsec_e2e_test_secret",
      CRON_SECRET: "e2e-cron-secret",
    },
  },
});
