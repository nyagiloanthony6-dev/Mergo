import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSuperAdmin } from "@/lib/auth";
import { flashParams, fail, str, type SP } from "@/lib/flash";
import { Flash } from "@/components/ui";
import { Logo } from "@/components/Logo";

async function createCompany(fd: FormData) {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_company", {
    p_company_name: str(fd, "company"),
    p_full_name: str(fd, "full_name"),
  });
  if (error) fail("/onboarding", error);
  redirect("/account-status");
}

export default async function Onboarding({ searchParams }: { searchParams: SP }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("id").eq("id", user.id).maybeSingle();
  if (profile) redirect("/");
  if (await isSuperAdmin()) redirect("/admin");
  const { error } = await flashParams(searchParams);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form action={createCompany} className="card w-full max-w-md space-y-4 p-6">
        <Logo />
        <div>
          <h1 className="font-display text-lg font-bold text-ink">Register your cargo company</h1>
          <p className="text-sm text-slate-500">You will be the company admin. Serengeti Labs reviews new companies before activation; staff accounts are added later under Settings.</p>
        </div>
        <Flash error={error} />
        <label className="block">
          <span className="label">Company name</span>
          <input name="company" required className="input" />
        </label>
        <label className="block">
          <span className="label">Your name</span>
          <input name="full_name" required className="input" />
        </label>
        <button className="btn w-full">Submit for approval</button>
      </form>
    </main>
  );
}
