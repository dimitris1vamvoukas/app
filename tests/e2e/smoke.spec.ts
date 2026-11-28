import { expect, test } from "@playwright/test";

test("landing page with pricing, legal pages and health check", async ({ page, request }) => {
  const health = await request.get("/api/health");
  expect(health.ok()).toBe(true);
  expect(await health.json()).toMatchObject({ ok: true, db: "pglite" });

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Accurate moving quotes from customer photos",
  );
  const pricing = page.getByTestId("pricing");
  await expect(pricing).toContainText("$79");
  await expect(pricing).toContainText("$149");
  await expect(pricing).toContainText("$299");
  await expect(page.getByText("Prices in AUD, plus GST.", { exact: false })).toBeVisible();

  await page.getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("heading", { name: "Terms of service" })).toBeVisible();
  await expect(page.getByText(/reviewed, edited and approved by the removalist company/)).toBeVisible();
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
  await expect(page.getByText(/Australian Privacy Principles/).first()).toBeVisible();
  await expect(page.getByText(/after 30 days on the Basic plan/)).toBeVisible();
});

test("security headers are set", async ({ request }) => {
  const res = await request.get("/");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  expect(res.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(res.headers()["x-powered-by"]).toBeUndefined();
});

test("the retention cron requires its secret", async ({ request }) => {
  expect((await request.get("/api/cron/purge")).status()).toBe(401);
  expect(
    (await request.get("/api/cron/purge", { headers: { authorization: "Bearer wrong" } })).status(),
  ).toBe(401);
  const ok = await request.get("/api/cron/purge", { headers: { authorization: "Bearer e2e-cron-secret" } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ ok: true });
});
