import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const signUpSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: z.string().min(10).max(200),
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

/** "165", "165.5", "$1,165.50" → cents. Rejects negatives and absurd values. */
export const dollarsToCents = z
  .string()
  .trim()
  .transform((s) => s.replace(/[$,\s]/g, ""))
  .pipe(z.string().regex(/^\d{1,6}(\.\d{1,2})?$/))
  .transform((s) => Math.round(Number(s) * 100));

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s));

export const settingsSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  contactEmail: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : s.toLowerCase()))
    .pipe(z.email().max(254).nullable()),
  contactPhone: optionalText(30),
  hourlyRate: dollarsToCents,
  fixedFee: dollarsToCents,
  extraManHourly: dollarsToCents,
  smsTemplate: z.string().trim().min(10).max(480),
  notifyEmail: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : s.toLowerCase()))
    .pipe(z.email().max(254).nullable()),
  notifyPhone: optionalText(30),
});

export const volumeRowSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{1,64}$/),
  label: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(40),
  volumeM3: z.coerce.number().min(0).max(50),
  variancePct: z.coerce.number().min(0).max(100),
  extraMinutes: z.coerce.number().int().min(0).max(600),
});

export const volumeTableSchema = z.array(volumeRowSchema).max(500);
