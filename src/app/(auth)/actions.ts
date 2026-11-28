"use server";

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/provider";
import { db } from "@/lib/db";
import { t } from "@/lib/i18n";
import { rateLimit } from "@/lib/rate-limit";
import { createCompanyWithOwner } from "@/lib/server/companies";
import { clientIp } from "@/lib/server/request";
import { signInSchema, signUpSchema } from "@/lib/validation/company";

export interface FormState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function signUpAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ip = await clientIp();
  if (!rateLimit(`signup:${ip}`, 10, 60 * 60_000).ok) return { error: t.auth.tooManyAttempts };
  const parsed = signUpSchema.safeParse({
    companyName: form.get("companyName"),
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      fieldErrors[key] = key === "password" ? t.auth.passwordHint : t.settings.invalid;
    }
    return { fieldErrors };
  }
  const { companyName, email, password } = parsed.data;
  const result = await auth().signUp(email, password);
  if ("error" in result)
    return { error: result.error === "email_taken" ? t.auth.emailTaken : t.auth.signUpFailed };
  const database = await db();
  await database.asSystem((tx) =>
    createCompanyWithOwner(tx, { name: companyName, userId: result.userId, email }),
  );
  redirect("/app/settings?welcome=1");
}

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ip = await clientIp();
  const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: t.auth.invalidCredentials };
  if (
    !rateLimit(`signin:${ip}`, 20, 60_000).ok ||
    !rateLimit(`signin:${parsed.data.email}`, 10, 10 * 60_000).ok
  ) {
    return { error: t.auth.tooManyAttempts };
  }
  const user = await auth().signIn(parsed.data.email, parsed.data.password);
  if (!user) return { error: t.auth.invalidCredentials };
  redirect("/app");
}

export async function signOutAction() {
  await auth().signOut();
  redirect("/login");
}
