import { expect, test } from "@playwright/test";
import { signUpCompany } from "./helpers";

test("a company signs up, changes its rates and sees them saved", async ({ page }) => {
  const { email, password } = await signUpCompany(page, "Southern Cross Movers");

  // Defaults are shown
  await expect(page.getByLabel("Hourly rate — 2 movers + truck")).toHaveValue("150");

  await page.getByLabel("Hourly rate — 2 movers + truck").fill("165");
  await page.getByLabel("Fixed fee (call-out / travel)").fill("180.50");
  await page.getByLabel("Each extra mover, per hour").fill("60");
  await page.getByLabel("Contact phone").fill("0412 345 678");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  // Persisted across a reload and a fresh login
  await page.reload();
  await expect(page.getByLabel("Hourly rate — 2 movers + truck")).toHaveValue("165");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/settings");
  await expect(page.getByLabel("Hourly rate — 2 movers + truck")).toHaveValue("165");
  await expect(page.getByLabel("Fixed fee (call-out / travel)")).toHaveValue("180.50");
  await expect(page.getByLabel("Each extra mover, per hour")).toHaveValue("60");
});

test("invalid rates are rejected", async ({ page }) => {
  await signUpCompany(page);
  await page.getByLabel("Hourly rate — 2 movers + truck").fill("-20");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Please check the highlighted fields.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Hourly rate — 2 movers + truck")).toHaveValue("150");
});

test("the volume table can be edited", async ({ page }) => {
  await signUpCompany(page);
  await page.goto("/app/settings/volumes");
  const sofa = page.getByLabel("Volume (m³) Sofa (3 seater)");
  await expect(sofa).toHaveValue("1.6");
  await sofa.fill("1.9");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Volume table saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Volume (m³) Sofa (3 seater)")).toHaveValue("1.9");
});

test("app pages require login", async ({ page }) => {
  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/login/);
});
