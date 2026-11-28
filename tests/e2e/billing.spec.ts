import { expect, test } from "@playwright/test";
import Stripe from "stripe";
import { signUpCompany } from "./helpers";

test("a new company is on the free trial and can subscribe to a plan", async ({ page }) => {
  await signUpCompany(page, "Trial Movers");
  await page.goto("/app/billing");
  await expect(page.getByTestId("billing-summary")).toContainText("Current plan: Free trial");
  await expect(page.getByTestId("billing-summary")).toContainText("14 day(s) left");
  await expect(page.getByTestId("usage")).toHaveText("This week: 0 of 60 quote requests");
  await expect(page.getByTestId("plan-basic")).toContainText("$79");
  await expect(page.getByTestId("plan-pro")).toContainText("$149");
  await expect(page.getByTestId("plan-enterprise")).toContainText("from$299");
  await expect(page.getByTestId("plan-basic")).toContainText("/week + GST");

  await page.getByTestId("plan-basic").getByRole("button", { name: "Choose Basic" }).click();
  await expect(page.getByRole("heading", { name: "Test checkout" })).toBeVisible();
  await page.getByRole("button", { name: "Simulate successful payment" }).click();
  await expect(page.getByText("Your Basic plan is active.")).toBeVisible();
  await expect(page.getByTestId("billing-summary")).toContainText("Current plan: Basic");
  await expect(page.getByTestId("usage")).toHaveText("This week: 0 of 20 quote requests");
  await expect(page.getByRole("button", { name: "Manage billing & invoices" })).toBeVisible();
});

test("the Stripe webhook endpoint only accepts correctly signed events", async ({ request }) => {
  const payload = JSON.stringify({
    id: "evt_e2e_1",
    object: "event",
    type: "charge.refunded",
    data: { object: {} },
  });
  const header = new Stripe("sk_test_dummy").webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_e2e_test_secret",
  });

  const ok = await request.post("/api/stripe/webhook", {
    data: payload,
    headers: { "stripe-signature": header, "content-type": "application/json" },
  });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ received: true, result: "ignored" });

  const unsigned = await request.post("/api/stripe/webhook", {
    data: payload,
    headers: { "content-type": "application/json" },
  });
  expect(unsigned.status()).toBe(400);

  const forged = new Stripe("sk_test_dummy").webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_attacker",
  });
  const bad = await request.post("/api/stripe/webhook", {
    data: payload,
    headers: { "stripe-signature": forged, "content-type": "application/json" },
  });
  expect(bad.status()).toBe(400);
});
