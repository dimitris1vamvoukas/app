import { expect, test, devices } from "@playwright/test";
import { completeCustomerFlow, createRequest, outbox, signUpCompany } from "./helpers";

test("customer submits → company is notified, reviews, edits, approves and sends the quote", async ({
  browser,
  page,
  request,
}) => {
  const company = await signUpCompany(page, "Harbourside Movers");
  const { link } = await createRequest(page, request, {
    name: "Sam Taylor",
    phone: "0413 222 333",
    email: "sam.taylor@example.com",
  });

  // Customer on their phone
  const phone = await browser.newContext({ ...devices["Pixel 7"] });
  await completeCustomerFlow(await phone.newPage(), link);
  await phone.close();

  // Company is notified by email
  await expect
    .poll(
      async () =>
        (await outbox(request)).some(
          (m) =>
            m.channel === "email" &&
            m.to === company.email &&
            /New quote request from Sam Taylor/.test(m.subject ?? ""),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);

  // List with status and search
  await page.goto("/app");
  await expect(page.getByTestId("quotes-table")).toContainText("Sam Taylor");
  await page.getByRole("link", { name: "Pending review" }).click();
  await expect(page.getByTestId("quotes-table")).toContainText("Pending review");
  await page.getByRole("searchbox", { name: "Search" }).or(page.getByLabel("Search")).fill("Taylor");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByTestId("quotes-table")).toContainText("Sam Taylor");
  await page
    .getByRole("link", { name: /^Q-\d+$/ })
    .first()
    .click();

  // Detail: route, access, photos, inventory, confidence, warnings, suggestion
  await expect(page.getByTestId("quote-status")).toHaveText("Pending review");
  await expect(page.getByTestId("route")).toContainText("km");
  await expect(page.getByTestId("warnings")).toContainText("A blurry photo was not used");
  const living = page.getByTestId("company-room-Living room");
  await expect(living.getByTestId("company-item-Sofa (3 seater)")).toBeVisible();
  await expect(living.getByTestId("company-item-Sofa (3 seater)")).toContainText("%");
  const suggested = await page.getByTestId("suggested-price").innerText();
  expect(suggested).toMatch(/^\$\d/);

  // Edit inventory and recalculate
  const sofa = living.getByTestId("company-item-Sofa (3 seater)");
  await sofa.getByRole("button", { name: "Increase Sofa (3 seater)" }).click();
  await expect(sofa.getByTestId("company-qty")).toHaveText("2");
  await page.getByRole("button", { name: "Recalculate volume & suggestion" }).click();
  await expect(page.getByTestId("suggested-price")).not.toHaveText(suggested);

  // Final figures, PDF preview, approve
  await page.getByLabel("Final price (AUD inc. GST)").fill("777");
  await page.getByLabel("Notes for the customer (optional)").fill("Includes mattress covers.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  const pdf = await page.request.get(page.url() + "/pdf");
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByRole("button", { name: "Approve quote" }).click();
  await expect(page.getByText("Quote approved. You can now send it.")).toBeVisible();
  await expect(page.getByTestId("quote-status")).toHaveText("Approved");

  // Send by SMS + email
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByText("Quote sent to Sam Taylor.")).toBeVisible();
  await expect(page.getByTestId("quote-status")).toHaveText("Sent");
  const messages = await outbox(request);
  const quoteSms = messages.filter((m) => m.channel === "sms" && m.to === "+61413222333").pop();
  expect(quoteSms?.body).toMatch(/your moving quote from Harbourside Movers is ready: http.*\/q\//);
  const quoteEmail = messages
    .filter((m) => m.channel === "email" && m.to === "sam.taylor@example.com")
    .pop() as { attachments?: { filename: string; bytes: number }[] } | undefined;
  expect(quoteEmail?.attachments?.[0]?.filename).toMatch(/^Q-\d+\.pdf$/);

  // Evidence page and ZIP
  await page.getByRole("link", { name: "Evidence" }).click();
  await expect(page.getByTestId("evidence-photo")).toHaveCount(4);
  await expect(page.getByTestId("evidence-photo").first()).toContainText("Uploaded");
  const zip = await page.request.get(page.url() + "/zip");
  expect(zip.headers()["content-type"]).toBe("application/zip");
  expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");

  // Sent filter
  await page.goto("/app?status=sent");
  await expect(page.getByTestId("quotes-table")).toContainText("Sam Taylor");
});

test("a company can't open another company's quote", async ({ browser, page, request }) => {
  await signUpCompany(page, "Owner Co");
  const { link } = await createRequest(page, request, { name: "Private Person", phone: "0414 000 111" });
  const phone = await browser.newContext({ ...devices["Pixel 7"] });
  await completeCustomerFlow(await phone.newPage(), link);
  await phone.close();
  await page.goto("/app");
  await page
    .getByRole("link", { name: /^Q-\d+$/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/quotes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /Private Person/ })).toBeVisible();
  const url = page.url();

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signUpCompany(otherPage, "Snoop Co");
  await otherPage.goto(url);
  await expect(otherPage.getByText("This page could not be found.")).toBeVisible();
  await expect(otherPage.getByText("Private Person")).toHaveCount(0);
  expect((await otherPage.request.get(url + "/pdf")).status()).toBe(404);
  expect((await otherPage.request.get(url + "/evidence/zip")).status()).toBe(404);
  await otherPage.goto("/app");
  await expect(otherPage.getByText("Private Person")).toHaveCount(0);
  await other.close();
});
