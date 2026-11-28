import Link from "next/link";
import { fill, t } from "@/lib/i18n";

export function SiteFooter({ year }: { year: number }) {
  return (
    <footer className="border-t border-zinc-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-zinc-600">
        <span>{fill(t.marketing.footerCopyright, { year })}</span>
        <nav className="flex gap-4">
          <Link href="/terms">{t.marketing.footerTerms}</Link>
          <Link href="/privacy">{t.marketing.footerPrivacy}</Link>
        </nav>
      </div>
    </footer>
  );
}
