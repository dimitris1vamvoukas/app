import Link from "next/link";
import { requireMember } from "@/lib/auth/member";
import { getSettings } from "@/lib/server/settings";
import { t } from "@/lib/i18n";
import { signOutAction } from "../(auth)/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const member = await requireMember();
  const settings = await getSettings(member);
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/app" className="font-semibold">
            {settings.companyName}
          </Link>
          <nav className="flex flex-wrap gap-4 text-sm text-zinc-700">
            <Link href="/app">{t.nav.quotes}</Link>
            <Link href="/app/requests/new">{t.nav.newRequest}</Link>
            <Link href="/app/settings">{t.nav.settings}</Link>
            <Link href="/app/settings/volumes">{t.nav.volumes}</Link>
            <Link href="/app/billing">{t.nav.billing}</Link>
          </nav>
          <form action={signOutAction} className="ml-auto">
            <button type="submit" className="text-sm text-zinc-600 hover:underline">
              {t.nav.signOut}
            </button>
          </form>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-6">{children}</div>
    </div>
  );
}
