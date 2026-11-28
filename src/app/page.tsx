import Link from "next/link";
import { Camera, ClipboardCheck, MessageSquareText, Sparkles } from "lucide-react";
import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/format";
import { PLAN_PRICES_CENTS, type PaidPlan } from "@/lib/billing/plans";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SiteFooter } from "@/components/site-footer";

const ICONS = [MessageSquareText, Camera, Sparkles, ClipboardCheck];
const PLANS: PaidPlan[] = ["basic", "pro", "enterprise"];

export const dynamic = "force-static";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <span className="text-lg font-bold">{t.app.name}</span>
          <nav className="flex items-center gap-3 text-sm">
            <Link href="/login">{t.marketing.login}</Link>
            <Button asChild size="sm">
              <Link href="/signup">{t.marketing.cta}</Link>
            </Button>
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <section className="mx-auto max-w-5xl px-4 py-16 text-center">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{t.marketing.headline}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-zinc-600">{t.marketing.subhead}</p>
          <div className="mt-8">
            <Button asChild size="lg">
              <Link href="/signup">{t.marketing.cta}</Link>
            </Button>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-4 pb-16">
          <h2 className="mb-6 text-center text-2xl font-semibold">{t.marketing.stepsTitle}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {t.marketing.steps.map((s, i) => {
              const Icon = ICONS[i]!;
              return (
                <Card key={s.title}>
                  <CardContent className="flex flex-col gap-2 pt-5">
                    <Icon className="h-6 w-6 text-[var(--brand)]" aria-hidden />
                    <h3 className="font-semibold">{s.title}</h3>
                    <p className="text-sm text-zinc-600">{s.body}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        <section id="pricing" className="bg-white py-16">
          <div className="mx-auto max-w-5xl px-4">
            <h2 className="text-center text-2xl font-semibold">{t.marketing.pricingTitle}</h2>
            <p className="mt-2 text-center text-sm text-zinc-600">{t.marketing.pricingNote}</p>
            <div className="mt-8 grid gap-4 md:grid-cols-3" data-testid="pricing">
              {PLANS.map((p) => (
                <Card key={p}>
                  <CardHeader>
                    <CardTitle>{t.billing.plans[p]}</CardTitle>
                    <div className="text-3xl font-bold">
                      {p === "enterprise" && (
                        <span className="mr-1 text-sm font-normal text-zinc-500">{t.billing.from}</span>
                      )}
                      {formatCents(PLAN_PRICES_CENTS[p], { whole: true })}
                      <span className="text-sm font-normal text-zinc-500"> {t.billing.perWeek}</span>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <ul className="list-disc pl-5 text-sm text-zinc-700">
                      {t.billing.features[p].map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter year={2026} />
    </div>
  );
}
