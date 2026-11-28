import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: t.requests.title };

export default function NewRequestPage() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{t.requests.title}</h1>
        <p className="text-sm text-zinc-600">{t.requests.description}</p>
      </div>
      <RequestForm />
    </div>
  );
}
