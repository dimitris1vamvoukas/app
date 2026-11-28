import { expect, type Page } from "@playwright/test";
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
