import Link from "next/link";
import { requireSuperAdmin, getProfile } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { signOut } from "@/app/login/actions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSuperAdmin();
  const profile = await getProfile();
  return (
    <div className="min-h-screen md:flex">
      <aside className="bg-ink p-3 text-white md:sticky md:top-0 md:flex md:h-screen md:w-56 md:flex-col md:p-4">
        <div className="mb-3 px-2 md:mb-6">
          <Logo dark />
          <div className="mt-3 rounded-md bg-saffron px-2 py-1.5 text-xs font-semibold text-ink">Platform admin</div>
        </div>
        <nav className="flex gap-1 md:flex-col">
          <Link href="/admin" className="rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white">Client companies</Link>
          <Link href="/admin/companies/new" className="rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white">+ New company</Link>
          {profile ? (
            profile.company.status === "active" ? (
              <Link href="/" className="rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white">Open {profile.company.name} →</Link>
            ) : (
              <Link href={`/admin/companies/${profile.company_id}`} className="rounded-md px-3 py-2 text-xs text-saffron hover:bg-white/5">
                {profile.company.name} is {profile.company.status} — open to activate
              </Link>
            )
          ) : (
            <span className="px-3 py-2 text-xs text-slate-400">You are not a user of any company yet. Create one under “New company” and add yourself, or ask for help.</span>
          )}
        </nav>
        <div className="mt-3 hidden border-t border-white/10 px-3 pt-3 text-xs text-slate-400 md:mt-auto md:block">
          <div className="truncate text-slate-200">{user.email}</div>
          <form action={signOut}><button className="mt-2 text-slate-300 hover:text-white">Sign out</button></form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
