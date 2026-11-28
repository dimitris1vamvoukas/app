import type { Metadata } from "next";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { SignInForm } from "../auth-forms";

export const metadata: Metadata = { title: t.auth.signIn };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <Card>
        <CardHeader>
          <h1 className="text-xl font-semibold">{t.auth.signInTitle}</h1>
        </CardHeader>
        <CardContent>
          <SignInForm />
        </CardContent>
      </Card>
    </main>
  );
}
