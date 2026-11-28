import { expect, test, devices } from "@playwright/test";
import { approveAndSendLatest, completeCustomerFlow, outbox } from "./helpers";

/**
 * The whole product, end to end, through the UI only:
 * landing → sign up → rates → photo link by SMS → customer flow on a phone → AI analysis → company notified →
 * review → approve (PDF) → send → customer accepts → company notified → subscribe to a plan.
 */
test("end to end: from sign-up to an accepted quote and a paid plan", async ({ browser, page, request }) => {
  // Landing → sign up
  await page.goto("/");
  await page.getByRole("link", { name: "Start 14-day free trial" }).first().click();
  const email = `owner-${Date.now()}@journey.example`;
  await page.getByLabel("Company name").fill("Journey Removals");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("journey-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/settings/);

  // Rates: 160 per hour for 2 men + truck, 120 fixed
  await page.getByLabel("Hourly rate — 2 movers + truck").fill("160");
  await page.getByLabel("Fixed fee (call-out / travel)").fill("120");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  // Request → SMS with link
  await page.getByRole("link", { name: "New request" }).click();
  await page.getByLabel("Customer name").fill("Jamie Journey");
  await page.getByLabel("Customer mobile").fill("0416 777 888");
  await page.getByLabel(/Customer email/).fill("jamie@journey.example");
  await page.getByRole("button", { name: "Create & send SMS" }).click();
  await expect(page.getByTestId("customer-link")).toBeVisible();
  const sms = (await outbox(request)).filter((m) => m.channel === "sms" && m.to === "+61416777888").pop();
  const match = sms?.body.match(/https?:\/\/\S+\/q\/[A-Za-z0-9_-]{43}/);
  expect(match).toBeTruthy();
  const photoLink = new URL(match![0]).pathname;

  // Customer on a phone
  const phoneCtx = await browser.newContext({ ...devices["Pixel 7"] });
  const phone = await phoneCtx.newPage();
  await completeCustomerFlow(phone, photoLink);

  // Company notified, reviews (price uses the new rates), approves and sends
  await expect
    .poll(async () =>
      (await outbox(request)).some(
        (m) => m.channel === "email" && m.to === email && /New quote request/.test(m.subject ?? ""),
      ),
    )
    .toBe(true);
  await page.goto("/app");
  await page
    .getByRole("link", { name: /^Q-\d+$/ })
    .first()
    .click();
  await expect(page.getByTestId("suggestion")).toContainText("Suggested price");
  const suggested = Number((await page.getByTestId("suggested-price").innerText()).replace(/[^\d.]/g, ""));
  // Hours are billed in 15-minute steps: 160 per hour → 40 per step, plus the 120 fixed fee.
  expect((suggested - 120) % 40).toBe(0);
  const { customerLink } = await approveAndSendLatest(page, request, "+61416777888");

  // Customer accepts the same price
  await phone.goto(customerLink);
  await expect(phone.getByTestId("quote-price")).toContainText(
    suggested.toLocaleString("en-AU", { minimumFractionDigits: 2 }),
  );
  await phone.getByRole("button", { name: "Accept quote" }).click();
  await expect(phone.getByRole("heading", { name: "Quote accepted — thank you!" })).toBeVisible();
  await phoneCtx.close();

  await expect
    .poll(async () =>
      (await outbox(request)).some(
        (m) => m.channel === "email" && m.to === email && /Jamie Journey accepted/.test(m.subject ?? ""),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(page.getByTestId("quote-status")).toHaveText("Accepted");

  // Subscribe
  await page.getByRole("link", { name: "Billing" }).click();
  await expect(page.getByTestId("usage")).toHaveText("This week: 1 of 60 quote requests");
  await page.getByTestId("plan-pro").getByRole("button", { name: "Choose Pro" }).click();
  await page.getByRole("button", { name: "Simulate successful payment" }).click();
  await expect(page.getByTestId("billing-summary")).toContainText("Current plan: Pro");
});
