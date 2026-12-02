"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { done, fail, numOrNull, optStr, str } from "@/lib/flash";

function admin() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
  return createAdminClient();
}

const companyFields = (fd: FormData) => ({
  name: str(fd, "name"),
  plan: optStr(fd, "plan"),
  monthly_fee_usd: numOrNull(fd, "monthly_fee_usd"),
  paid_until: optStr(fd, "paid_until"),
  phone: optStr(fd, "phone"),
  email: optStr(fd, "email"),
  address: optStr(fd, "address"),
  tin: optStr(fd, "tin"),
  platform_notes: optStr(fd, "platform_notes"),
});

export async function createClientCompany(fd: FormData) {
  await requireSuperAdmin();
  const db = admin();
  const back = "/admin/companies/new";

  const { data: company, error } = await db
    .from("companies")
    .insert({ ...companyFields(fd), status: "active", approved_at: new Date().toISOString() })
    .select("id")
    .single();
  if (error) fail(back, error);

  const { data: u, error: e2 } = await db.auth.admin.createUser({
    email: str(fd, "admin_email"),
    password: str(fd, "admin_password"),
    email_confirm: true,
  });
  if (e2) {
    await db.from("companies").delete().eq("id", company.id);
    fail(back, e2);
  }
  const { error: e3 } = await db
    .from("profiles")
    .insert({ id: u.user!.id, company_id: company.id, full_name: str(fd, "admin_name"), role: "admin" });
  if (e3) {
    await db.auth.admin.deleteUser(u.user!.id);
    await db.from("companies").delete().eq("id", company.id);
    fail(back, e3);
  }
  redirect(`/admin/companies/${company.id}?ok=` + encodeURIComponent("Company created. Share the admin login with the client."));
}

export async function updateClientCompany(fd: FormData) {
  await requireSuperAdmin();
  const id = str(fd, "id");
  const { error } = await admin().from("companies").update(companyFields(fd)).eq("id", id);
  if (error) fail(`/admin/companies/${id}`, error);
  done(`/admin/companies/${id}`, "Saved");
}

export async function setCompanyStatus(fd: FormData) {
  await requireSuperAdmin();
  const id = str(fd, "id");
  const status = str(fd, "status");
  if (!["active", "suspended", "pending"].includes(status)) fail(`/admin/companies/${id}`, "Invalid status");
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status };
  if (status === "active") Object.assign(patch, { approved_at: now, suspended_at: null });
  if (status === "suspended") patch.suspended_at = now;
  const db = admin();
  // keep approved_at from the first approval
  if (status === "active") {
    const { data } = await db.from("companies").select("approved_at").eq("id", id).single();
    if (data?.approved_at) patch.approved_at = data.approved_at;
  }
  const { error } = await db.from("companies").update(patch).eq("id", id);
  if (error) fail(`/admin/companies/${id}`, error);
  revalidatePath("/admin");
  done(`/admin/companies/${id}`, status === "active" ? "Company is active" : status === "suspended" ? "Company suspended — its users are locked out" : "Status updated");
}

/** Extend paid-until by N months from the later of today or the current paid-until date. */
export async function extendSubscription(fd: FormData) {
  await requireSuperAdmin();
  const id = str(fd, "id");
  const months = Number(str(fd, "months") || 1);
  const db = admin();
  const { data } = await db.from("companies").select("paid_until").eq("id", id).single();
  const today = new Date(new Date().toISOString().slice(0, 10));
  const base = data?.paid_until && new Date(data.paid_until) > today ? new Date(data.paid_until) : today;
  base.setUTCMonth(base.getUTCMonth() + months);
  const paid_until = base.toISOString().slice(0, 10);
  const { error } = await db.from("companies").update({ paid_until }).eq("id", id);
  if (error) fail(`/admin/companies/${id}`, error);
  done(`/admin/companies/${id}`, `Paid until ${paid_until}`);
}

export async function addCompanyUser(fd: FormData) {
  await requireSuperAdmin();
  const id = str(fd, "company_id");
  const db = admin();
  const { data: u, error } = await db.auth.admin.createUser({ email: str(fd, "email"), password: str(fd, "password"), email_confirm: true });
  if (error) fail(`/admin/companies/${id}`, error);
  const { error: e2 } = await db.from("profiles").insert({ id: u.user!.id, company_id: id, full_name: str(fd, "full_name"), role: str(fd, "role") });
  if (e2) {
    await db.auth.admin.deleteUser(u.user!.id);
    fail(`/admin/companies/${id}`, e2);
  }
  done(`/admin/companies/${id}`, "User added");
}

export async function resetUserPassword(fd: FormData) {
  await requireSuperAdmin();
  const id = str(fd, "company_id");
  const password = str(fd, "password");
  if (password.length < 8) fail(`/admin/companies/${id}`, "Password must be at least 8 characters");
  const { error } = await admin().auth.admin.updateUserById(str(fd, "user_id"), { password });
  if (error) fail(`/admin/companies/${id}`, error);
  done(`/admin/companies/${id}`, "Password reset — share the new password with the user");
}

export async function setUserBlocked(fd: FormData) {
  await requireSuperAdmin();
  const id = str(fd, "company_id");
  const block = str(fd, "block") === "true";
  const { error } = await admin().auth.admin.updateUserById(str(fd, "user_id"), { ban_duration: block ? "876000h" : "none" });
  if (error) fail(`/admin/companies/${id}`, error);
  done(`/admin/companies/${id}`, block ? "User blocked" : "User unblocked");
}
