"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Alert } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { signInAction, signUpAction, type FormState } from "./actions";

function Field({
  name,
  label,
  type = "text",
  error,
  hint,
  autoComplete,
}: {
  name: string;
  label: string;
  type?: string;
  error?: string;
  hint?: string;
  autoComplete?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} type={type} required autoComplete={autoComplete} aria-invalid={!!error} />
      {(error ?? hint) && (
        <p className={error ? "text-xs text-red-600" : "text-xs text-zinc-500"}>{error ?? hint}</p>
      )}
    </div>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(signUpAction, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field
        name="companyName"
        label={t.auth.companyName}
        error={state.fieldErrors?.companyName}
        autoComplete="organization"
      />
      <Field
        name="email"
        label={t.auth.email}
        type="email"
        error={state.fieldErrors?.email}
        autoComplete="email"
      />
      <Field
        name="password"
        label={t.auth.password}
        type="password"
        hint={t.auth.passwordHint}
        error={state.fieldErrors?.password}
        autoComplete="new-password"
      />
      <Button type="submit" disabled={pending}>
        {t.auth.signUp}
      </Button>
      <p className="text-center text-sm text-zinc-600">
        {t.auth.haveAccount}{" "}
        <Link className="font-medium underline" href="/login">
          {t.auth.signIn}
        </Link>
      </p>
    </form>
  );
}

export function SignInForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(signInAction, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field name="email" label={t.auth.email} type="email" autoComplete="email" />
      <Field name="password" label={t.auth.password} type="password" autoComplete="current-password" />
      <Button type="submit" disabled={pending}>
        {t.auth.signIn}
      </Button>
      <p className="text-center text-sm text-zinc-600">
        {t.auth.noAccount}{" "}
        <Link className="font-medium underline" href="/signup">
          {t.auth.createOne}
        </Link>
      </p>
    </form>
  );
}
