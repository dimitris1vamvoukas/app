import { expect, test } from "@playwright/test";
import { createRequest, signUpCompany } from "./helpers";

test("company creates a request; the SMS link opens the branded page; tampered links don't", async ({
  page,
  request,
}) => {
  await signUpCompany(page, "Koala Moving Co");
  const { link, sms } = await createRequest(page, request, { name: "Taylor Brown", phone: "0412 555 777" });
  expect(sms.to).toBe("+61412555777");
  expect(sms.body).toContain("Hi Taylor");
  expect(sms.body).toContain(link);

  await page.goto(link);
  await expect(page.getByTestId("brand-name")).toHaveText("Koala Moving Co");

  const tampered = link.slice(0, -1) + (link.endsWith("A") ? "B" : "A");
  await page.goto(tampered);
  await expect(page.getByRole("heading", { name: "This link isn't valid" })).toBeVisible();

  await page.goto("/q/not-a-token");
  await expect(page.getByRole("heading", { name: "This link isn't valid" })).toBeVisible();
});

test("invalid phone numbers are rejected", async ({ page }) => {
  await signUpCompany(page);
  await page.goto("/app/requests/new");
  await page.getByLabel("Customer name").fill("Pat");
  await page.getByLabel("Customer mobile").fill("02 9876 5432");
  await page.getByRole("button", { name: "Create & send SMS" }).click();
  await expect(page.getByText("Please enter a valid Australian mobile number.")).toBeVisible();
});
