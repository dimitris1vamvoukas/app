import { expect, test, devices, type Browser, type APIRequestContext, type Page } from "@playwright/test";
import { approveAndSendLatest, completeCustomerFlow, createRequest, outbox, signUpCompany } from "./helpers";

async function sentQuote(
  browser: Browser,
  page: Page,
  request: APIRequestContext,
  name: string,
  phone: string,
  e164: string,
) {
  const company = await signUpCompany(page, `${name} Movers`);
  const { link } = await createRequest(page, request, { name, phone });
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  const customer = await ctx.newPage();
  await completeCustomerFlow(customer, link);
  const { quoteUrl, customerLink } = await approveAndSendLatest(page, request, e164);
  return { company, customer, ctx, quoteUrl, customerLink, photoLink: link };
}

test("customer views the PDF and accepts; the company is notified", async ({ browser, page, request }) => {
  const s = await sentQuote(browser, page, request, "Alex Accept", "0415 100 200", "+61415100200");

  // The old photo link no longer works once the quote is sent
  await s.customer.goto(s.photoLink);
  await expect(s.customer.getByRole("heading", { name: "This link isn't valid" })).toBeVisible();

  await s.customer.goto(s.customerLink);
  await expect(s.customer.getByRole("heading", { name: "Your moving quote" })).toBeVisible();
  await expect(s.customer.getByTestId("quote-price")).toContainText("$");
  await expect(s.customer.getByText(/You'll be charged for the actual hours worked/)).toBeVisible();
  const pdf = await s.customer.request.get(`/api/q/${s.customerLink.split("/q/")[1]}/pdf`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");

  await s.customer.getByRole("button", { name: "Accept quote" }).click();
  await expect(s.customer.getByRole("heading", { name: "Quote accepted — thank you!" })).toBeVisible();
  await s.customer.reload();
  await expect(s.customer.getByRole("heading", { name: "Quote accepted — thank you!" })).toBeVisible();
  await expect(s.customer.getByRole("button", { name: "Decline" })).toHaveCount(0);

  await expect
    .poll(async () =>
      (await outbox(request)).some(
        (m) =>
          m.channel === "email" &&
          m.to === s.company.email &&
          /Alex Accept accepted quote/.test(m.subject ?? ""),
      ),
    )
    .toBe(true);
  await page.goto(s.quoteUrl);
  await expect(page.getByTestId("quote-status")).toHaveText("Accepted");
  await expect(page.getByText(/Accepted by the customer on/)).toBeVisible();
  await page.goto("/app?status=accepted");
  await expect(page.getByTestId("quotes-table")).toContainText("Alex Accept");
  await s.ctx.close();
});

test("customer declines with a comment; the company sees it", async ({ browser, page, request }) => {
  const s = await sentQuote(browser, page, request, "Robin Reject", "0415 300 400", "+61415300400");
  await s.customer.goto(s.customerLink);
  await s.customer.getByRole("button", { name: "Decline" }).click();
  await s.customer.getByLabel("Anything we should know? (optional)").fill("We decided to stay another year.");
  await s.customer.getByRole("button", { name: "Decline quote" }).click();
  await expect(s.customer.getByRole("heading", { name: "Quote declined" })).toBeVisible();

  await expect
    .poll(async () =>
      (await outbox(request)).some(
        (m) =>
          m.channel === "email" &&
          m.to === s.company.email &&
          /Robin Reject declined quote/.test(m.subject ?? ""),
      ),
    )
    .toBe(true);
  await page.goto(s.quoteUrl);
  await expect(page.getByTestId("quote-status")).toHaveText("Rejected");
  await expect(page.getByText("Customer comment: We decided to stay another year.")).toBeVisible();
  await s.ctx.close();
});
