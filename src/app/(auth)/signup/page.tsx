import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { SignUpForm } from "../auth-forms";

export const metadata: Metadata = { title: t.auth.signUp };

export default function SignUpPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <Card>
        <CardHeader>
          <h1 className="text-xl font-semibold">{t.auth.signUpTitle}</h1>
          <CardDescription>{t.auth.signUpSubtitle}</CardDescription>
        </CardHeader>
        <CardContent>
          <SignUpForm />
        </CardContent>
      </Card>
    </main>
  );
}
