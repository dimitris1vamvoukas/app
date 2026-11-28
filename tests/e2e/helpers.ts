import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

export async function signUpCompany(page: Page, companyName = "Test Removals Co") {
  const email = `owner-${randomUUID().slice(0, 8)}@example.com`;
  const password = "correct-horse-battery";
  await page.goto("/signup");
  await page.getByLabel("Company name").fill(companyName);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/settings/);
  return { email, password, companyName };
}

export interface OutboxMessage {
  channel: "sms" | "email";
  to: string;
  subject?: string;
  body: string;
}

export async function outbox(request: APIRequestContext): Promise<OutboxMessage[]> {
  const res = await request.get("/api/dev/outbox");
  expect(res.ok()).toBe(true);
  return (await res.json()) as OutboxMessage[];
}

/** Creates a customer request from the dashboard and returns the link from the mock SMS. */
export async function createRequest(
  page: Page,
  request: APIRequestContext,
  customer: { name: string; phone: string; email?: string },
) {
  await page.goto("/app/requests/new");
  await page.getByLabel("Customer name").fill(customer.name);
  await page.getByLabel("Customer mobile").fill(customer.phone);
  if (customer.email) await page.getByLabel(/Customer email/).fill(customer.email);
  await page.getByRole("button", { name: "Create & send SMS" }).click();
  const linkInput = page.getByTestId("customer-link");
  await expect(linkInput).toBeVisible();
  const link = await linkInput.inputValue();
  const sms = (await outbox(request)).filter((m) => m.channel === "sms" && m.body.includes(link)).pop();
  if (!sms) throw new Error("SMS with link not found in outbox");
  return { link: new URL(link).pathname, sms };
}

const fixtures = "tests/fixtures/photos";

/** Customer completes the flow on their phone with two rooms of fixture photos (one blurry). */
export async function completeCustomerFlow(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByLabel("Moving from").fill("church parramatta");
  await page
    .getByRole("option")
    .filter({ hasText: /Church St, Parramatta/ })
    .first()
    .click();
  await page.getByLabel("Moving to").fill("bondi");
  await page
    .getByRole("option")
    .filter({ hasText: /Beach Rd, Bondi Beach/ })
    .first()
    .click();
  await page.getByLabel("Moving date").fill("2027-03-10");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Living room" }).click();
  await expect(page.getByTestId("room-list")).toContainText("Living room");
  await page.getByRole("button", { name: "Master bedroom" }).click();
  await expect(page.getByTestId("room-list")).toContainText("Master bedroom");
  await page.getByRole("button", { name: "Continue" }).click();
  await page
    .getByTestId("gallery-Living room")
    .setInputFiles([`${fixtures}/room-1.jpg`, `${fixtures}/room-2.jpg`]);
  await expect(page.getByTestId("room-photos-Living room")).toContainText("2 photo(s)");
  await page
    .getByTestId("gallery-Master bedroom")
    .setInputFiles([`${fixtures}/room-3.jpg`, `${fixtures}/blurry-unique.jpg`]);
  await expect(page.getByTestId("room-photos-Master bedroom")).toContainText("2 photo(s)");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Access at each address" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click(); // no special items
  await page.getByLabel("Estimated number of boxes").fill("20");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("review-room-Living room").getByTestId("item-Sofa (3 seater)")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByLabel("I agree to the privacy notice").check();
  await page.getByRole("button", { name: /^Send to / }).click();
  await expect(page.getByRole("heading", { name: /^Thanks/ })).toBeVisible();
}

/** Company side: open the newest quote, approve it as suggested and send it. Returns the customer's quote link. */
export async function approveAndSendLatest(
  page: Page,
  request: APIRequestContext,
  customerPhoneE164: string,
) {
  await page.goto("/app");
  await page
    .getByRole("link", { name: /^Q-\d+$/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/quotes\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("quote-status")).toHaveText("Pending review", { timeout: 30_000 });
  await page.getByRole("button", { name: "Approve quote" }).click();
  await expect(page.getByTestId("quote-status")).toHaveText("Approved");
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByTestId("quote-status")).toHaveText("Sent");
  const sms = (await outbox(request)).filter((m) => m.channel === "sms" && m.to === customerPhoneE164).pop();
  const url = sms?.body.match(/https?:\/\/\S+\/q\/[A-Za-z0-9_-]{43}/)?.[0];
  if (!url) throw new Error("quote link not found in SMS");
  return { quoteUrl: page.url(), customerLink: new URL(url).pathname };
}
