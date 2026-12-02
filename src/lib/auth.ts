import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "origin" | "documentation" | "warehouse" | "finance";
export type CompanyStatus = "pending" | "active" | "suspended";

export type Company = {
  id: string;
  name: string;
  heavy_kg_per_cbm: number;
  status: CompanyStatus;
  plan: string | null;
  paid_until: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  tin: string | null;
  default_dial_code: string;
};

export type Profile = {
  id: string;
  company_id: string;
  full_name: string | null;
  role: Role;
  branch_id: string | null;
  company: Company;
};

const COMPANY_COLS = "id, name, heavy_kg_per_cbm, status, plan, paid_until, phone, email, address, tin, default_dial_code";

export const getUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export const isSuperAdmin = cache(async () => {
  const user = await getUser();
  if (!user) return false;
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_super_admin");
  return data === true;
});

/** Profile + company of the signed-in user, whatever the company's status. */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select(`id, company_id, full_name, role, branch_id, company:companies(${COMPANY_COLS})`)
    .eq("id", user.id)
    .maybeSingle();
  return (data as unknown as Profile) ?? null;
});

/** Signed-in staff of an ACTIVE company, or redirect to login / onboarding / status page. */
export const requireProfile = cache(async (): Promise<Profile> => {
  const user = await getUser();
  if (!user) redirect("/login");
  const profile = await getProfile();
  if (!profile) redirect((await isSuperAdmin()) ? "/admin" : "/onboarding");
  if (profile.company.status !== "active") redirect("/account-status");
  return profile;
});

export async function requireAdmin() {
  const p = await requireProfile();
  if (p.role !== "admin") redirect("/?error=" + encodeURIComponent("Only admins can change settings"));
  return p;
}

/** Platform owner (Serengeti Labs). Everyone else gets a 404. */
export async function requireSuperAdmin() {
  const user = await getUser();
  if (!user) redirect("/login");
  if (!(await isSuperAdmin())) notFound();
  return user;
}
