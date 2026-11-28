import { describe, expect, it } from "vitest";
import { dollarsToCents, settingsSchema, signUpSchema } from "@/lib/validation/company";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

describe("dollarsToCents", () => {
  it.each([
    ["150", 15000],
    ["165.5", 16550],
    ["$1,165.50", 116550],
    [" 0 ", 0],
  ])("%s → %i cents", (input, cents) => {
    expect(dollarsToCents.parse(input)).toBe(cents);
  });
  it.each(["-20", "abc", "1.234", "", "10000000"])("rejects %s", (input) => {
    expect(dollarsToCents.safeParse(input).success).toBe(false);
  });
});

describe("schemas", () => {
  it("normalises sign-up email and enforces password length", () => {
    expect(
      signUpSchema.parse({ companyName: "Acme", email: " A@B.com ", password: "0123456789" }).email,
    ).toBe("a@b.com");
    expect(signUpSchema.safeParse({ companyName: "Acme", email: "a@b.com", password: "short" }).success).toBe(
      false,
    );
  });
  it("turns empty optional settings into null", () => {
    const v = settingsSchema.parse({
      companyName: "Acme",
      contactEmail: "",
      contactPhone: "",
      hourlyRate: "150",
      fixedFee: "150",
      extraManHourly: "55",
      smsTemplate: "Hi {customer_name} {link}",
      notifyEmail: "",
      notifyPhone: "",
    });
    expect(v.contactEmail).toBeNull();
    expect(v.hourlyRate).toBe(15000);
  });
});

describe("password hashing", () => {
  it("verifies the right password only", async () => {
    const h = await hashPassword("correct-horse-battery");
    expect(await verifyPassword("correct-horse-battery", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});
