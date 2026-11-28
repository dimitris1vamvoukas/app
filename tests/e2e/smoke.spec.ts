import { expect, test } from "@playwright/test";

test("home page and health check respond", async ({ page, request }) => {
  const health = await request.get("/api/health");
  expect(health.ok()).toBe(true);
  expect(await health.json()).toMatchObject({ ok: true, db: "pglite" });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MoveQuote" })).toBeVisible();
});
