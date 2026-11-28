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
