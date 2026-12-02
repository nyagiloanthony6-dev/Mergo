import { redirect } from "next/navigation";
import { getProfile, getUser } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { signOut } from "@/app/login/actions";

export default async function AccountStatus() {
  if (!(await getUser())) redirect("/login");
  const profile = await getProfile();
  if (!profile) redirect("/onboarding");
  if (profile.company.status === "active") redirect("/");
  const pending = profile.company.status === "pending";
  const support = process.env.NEXT_PUBLIC_SUPPORT_CONTACT;

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-md space-y-4 p-6">
        <Logo />
        <h1 className="font-display text-lg font-bold text-ink">{pending ? "Account awaiting approval" : "Account suspended"}</h1>
        <p className="text-sm text-slate-600">
          {pending ? (
            <><b>{profile.company.name}</b> has been registered. Serengeti Labs will review and activate your account shortly. You will be able to sign in and start working as soon as it is approved.</>
          ) : (
            <>Access for <b>{profile.company.name}</b> is currently suspended. Your data is safe. Please contact Serengeti Labs to restore access.</>
          )}
        </p>
        {support && <p className="rounded-md bg-slate-50 p-3 text-sm">Contact: <b>{support}</b></p>}
        <form action={signOut}><button className="btn-secondary w-full">Sign out</button></form>
      </div>
    </main>
  );
}
