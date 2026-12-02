import Link from "next/link";
import { isSuperAdmin, requireProfile } from "@/lib/auth";
import { date } from "@/lib/format";
import { Nav } from "@/components/Nav";
import { Logo } from "@/components/Logo";
import { signOut } from "@/app/login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile();
  const superAdmin = await isSuperAdmin();
  const paidUntil = profile.company.paid_until;
  const daysLeft = paidUntil ? Math.ceil((new Date(paidUntil).getTime() - new Date(new Date().toISOString().slice(0, 10)).getTime()) / 864e5) : null;
  const support = process.env.NEXT_PUBLIC_SUPPORT_CONTACT;
  return (
    <div className="min-h-screen md:flex">
      <aside className="no-print bg-ink p-3 text-white md:sticky md:top-0 md:flex md:h-screen md:w-56 md:flex-col md:p-4">
        <div className="mb-3 px-2 md:mb-6">
          <Logo dark />
          <div className="mt-3 truncate rounded-md bg-white/5 px-2 py-1.5 text-xs text-slate-300">{profile.company.name}</div>
        </div>
        <Nav />
        {superAdmin && (
          <Link href="/admin" className="mt-2 block rounded-md bg-saffron px-3 py-2 text-sm font-semibold text-ink hover:opacity-90">Platform admin</Link>
        )}
        <div className="mt-3 hidden border-t border-white/10 px-3 pt-3 text-xs text-slate-400 md:mt-auto md:block">
          <div className="truncate text-slate-200">{profile.full_name}</div>
          <div className="capitalize">{profile.role}</div>
          <form action={signOut}>
            <button className="mt-2 text-slate-300 hover:text-white">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        {daysLeft !== null && daysLeft <= 5 && (
          <div className={`no-print mb-4 rounded-md border px-4 py-3 text-sm ${daysLeft < 0 ? "border-coral/30 bg-coral/10 text-coral" : "border-saffron/40 bg-saffron-soft text-amber-900"}`}>
            {daysLeft < 0 ? <>Your Mergo subscription was due on <b>{date(paidUntil)}</b>. Please renew to avoid interruption.</> : <>Your Mergo subscription is due on <b>{date(paidUntil)}</b>.</>}
            {support && <> Contact {support}.</>}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
