import { expect, test, devices, type Browser, type Page } from "@playwright/test";
import { createRequest, signUpCompany } from "./helpers";

const fixtures = "tests/fixtures/photos";

async function companyLink(browser: Browser, request: Parameters<typeof createRequest>[1]) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signUpCompany(page, "Wattle Removals");
  const { link } = await createRequest(page, request, { name: "Riley Jones", phone: "0412 111 222" });
  await ctx.close();
  return link;
}

async function chooseAddress(page: Page, label: string, query: string, expected: RegExp) {
  await page.getByLabel(label).fill(query);
  await page.getByRole("option").filter({ hasText: expected }).first().click();
  await expect(page.getByLabel(label)).toHaveValue(expected);
}

test.use({ ...devices["Pixel 7"] });

test.describe("customer flow on a phone", () => {
  test("completes the whole flow with test photos, and progress is saved", async ({ browser, request }) => {
    const link = await companyLink(browser, request);
    const ctx = await browser.newContext({ ...devices["Pixel 7"] });
    const page = await ctx.newPage();

    // Welcome, branded
    await page.goto(link);
    await expect(page.getByTestId("brand-name")).toHaveText("Wattle Removals");
    await expect(page.getByRole("heading", { name: /Hi Riley/ })).toBeVisible();
    await expect(page.getByText(/exact price for your move — no surprises/)).toBeVisible();
    await page.getByRole("button", { name: "Get started" }).click();

    // Addresses + date
    await chooseAddress(page, "Moving from", "church parramatta", /Church St, Parramatta/);
    await chooseAddress(page, "Moving to", "bondi", /Beach Rd, Bondi Beach/);
    await page.getByLabel("Moving date").fill("2027-02-15");
    await page.getByRole("button", { name: "Continue" }).click();

    // Rooms: quick buttons + free name
    await page.getByRole("button", { name: "Living room" }).click();
    await expect(page.getByTestId("room-list")).toContainText("Living room");
    await page.getByRole("button", { name: "Master bedroom" }).click();
    await page.getByPlaceholder("Other room name").fill("Sunroom");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("room-list")).toContainText("Sunroom");
    await page.getByRole("button", { name: "Remove Sunroom" }).click();
    await expect(page.getByTestId("room-list")).not.toContainText("Sunroom");
    await page.getByRole("button", { name: "Continue" }).click();

    // Progress is saved: reload resumes on the photos step
    await expect(page.getByRole("heading", { name: "Photos of each room" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Photos of each room" })).toBeVisible();
    await expect(page.getByText("Example: a wide shot from the doorway")).toBeVisible();

    // Continue is blocked until every room has a photo
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Add at least one photo of each room.")).toBeVisible();

    await page
      .getByTestId("gallery-Living room")
      .setInputFiles([`${fixtures}/room-1.jpg`, `${fixtures}/room-2.jpg`]);
    await expect(page.getByTestId("room-photos-Living room")).toContainText("2 photo(s)");
    await page.getByTestId("camera-Master bedroom").setInputFiles(`${fixtures}/room-3.jpg`);
    await page.getByTestId("gallery-Master bedroom").setInputFiles(`${fixtures}/blurry.jpg`);
    await expect(page.getByTestId("room-photos-Master bedroom")).toContainText("2 photo(s)");
    await page.getByRole("button", { name: "Continue" }).click();

    // Access
    await expect(page.getByRole("heading", { name: "Access at each address" })).toBeVisible();
    await page.locator("#destination-type").selectOption("apartment");
    await page.locator("#destination-floor").fill("3");
    await page.getByRole("group", { name: "Moving to" }).getByLabel("Lift available").check();
    await page.getByRole("button", { name: "Continue" }).click();

    // Special items
    await page.getByLabel("Upright piano").check();
    await page.getByLabel("Upright piano — Details (optional)").fill("Yamaha, ground floor");
    await page.getByRole("button", { name: "Continue" }).click();

    // Boxes
    await page.getByLabel("Estimated number of boxes").fill("30");
    await page.getByRole("button", { name: "Continue" }).click();

    // Editable summary of what the AI detected
    await expect(page.getByRole("heading", { name: "Check what we found" })).toBeVisible();
    const living = page.getByTestId("review-room-Living room");
    await expect(living.getByTestId("item-Sofa (3 seater)")).toBeVisible({ timeout: 30_000 });
    const armchairs = living.getByTestId("item-Armchair");
    await expect(armchairs.getByTestId("qty")).toHaveText("2");
    await armchairs.getByRole("button", { name: "Increase Armchair" }).click();
    await expect(armchairs.getByTestId("qty")).toHaveText("3");
    await living.getByLabel("Staying: Sofa (3 seater)").check();
    await expect(living.getByLabel("Staying: Sofa (3 seater)")).toBeChecked();
    const bedroom = page.getByTestId("review-room-Master bedroom");
    await expect(bedroom.getByTestId("item-Bed (queen)")).toBeVisible({ timeout: 30_000 });
    await bedroom
      .getByRole("combobox", { name: "Add an item to Master bedroom" })
      .selectOption({ label: "Treadmill / exercise machine" });
    await bedroom.getByRole("button", { name: "Add" }).click();
    await expect(bedroom.getByTestId("item-Treadmill / exercise machine")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();

    // Optional audio — discreet, skippable
    await expect(page.getByRole("heading", { name: "Anything else to tell us?" })).toBeVisible();
    await page.getByRole("button", { name: "Skip" }).click();

    // Privacy notice must be accepted
    const send = page.getByRole("button", { name: "Send to Wattle Removals" });
    await expect(send).toBeDisabled();
    await page.getByLabel("I agree to the privacy notice").check();
    await send.click();

    // Confirmation, no price
    await expect(page.getByRole("heading", { name: "Thanks, Riley!" })).toBeVisible();
    await expect(page.getByText("$")).toHaveCount(0);

    // Reopening the link shows the confirmation, not the form
    await page.reload();
    await expect(page.getByRole("heading", { name: "Thanks, Riley!" })).toBeVisible();
    await ctx.close();
  });

  test("rejects files that aren't images", async ({ browser, request }) => {
    const link = await companyLink(browser, request);
    const page = await browser.newPage({ ...devices["Pixel 7"] });
    await page.goto(link);
    await page.getByRole("button", { name: "Get started" }).click();
    await chooseAddress(page, "Moving from", "george sydney", /George St, Sydney/);
    await chooseAddress(page, "Moving to", "king newtown", /King St, Newtown/);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Kitchen" }).click();
    await expect(page.getByTestId("room-list")).toContainText("Kitchen");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByTestId("gallery-Kitchen").setInputFiles(`${fixtures}/not-an-image.jpg`);
    await expect(page.getByText("That file isn't a photo we can use.")).toBeVisible();
    await expect(page.getByTestId("room-photos-Kitchen")).toContainText("No photos yet");
  });
});
