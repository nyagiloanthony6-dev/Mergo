import { notFound } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { flashParams, type SP } from "@/lib/flash";
import { date, dateTime, num, usd } from "@/lib/format";
import { Badge, Card, Field, Flash, PageHeader, Stat } from "@/components/ui";
import { addCompanyUser, extendSubscription, resetUserPassword, setCompanyStatus, setUserBlocked, updateClientCompany } from "../../actions";

const ROLES = ["admin", "origin", "documentation", "warehouse", "finance"];

export default async function CompanyDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await requireSuperAdmin();
  const { id } = await params;
  const { error, ok } = await flashParams(searchParams);
  const db = createAdminClient();
  const [{ data: c }, { data: usage }, { data: profiles }] = await Promise.all([
    db.from("companies").select("*").eq("id", id).maybeSingle(),
    db.from("v_platform_company_usage").select("*").eq("id", id).maybeSingle(),
    db.from("profiles").select("*").eq("company_id", id).order("created_at"),
  ]);
  if (!c) notFound();
  const users = await Promise.all(
    (profiles ?? []).map(async (p) => {
      const { data } = await db.auth.admin.getUserById(p.id);
      const banned = !!data.user?.banned_until && new Date(data.user.banned_until) > new Date();
      return { ...p, email: data.user?.email, last_sign_in: data.user?.last_sign_in_at, banned };
    }),
  );
  const today = new Date().toISOString().slice(0, 10);
  const late = c.paid_until && c.paid_until < today;

  const statusButton = (status: string, label: string, cls = "btn-secondary") => (
    <form action={setCompanyStatus}>
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="status" value={status} />
      <button className={cls}>{label}</button>
    </form>
  );

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title={c.name}
        subtitle={<span className="flex items-center gap-2"><Badge value={c.status === "active" ? "ok" : c.status === "pending" ? "stuffing" : "short"} label={c.status} /> created {date(c.created_at)}{c.approved_at && <> · approved {date(c.approved_at)}</>}{c.suspended_at && c.status === "suspended" && <> · suspended {date(c.suspended_at)}</>}</span>}
        actions={
          <>
            {c.status === "pending" && statusButton("active", "Approve company", "btn")}
            {c.status === "suspended" && statusButton("active", "Reactivate", "btn")}
            {c.status === "active" && statusButton("suspended", "Suspend", "btn-danger")}
          </>
        }
      />
      <Flash error={error} ok={ok} />

      <div className="grid gap-4 sm:grid-cols-5">
        <Stat label="Users" value={usage?.users ?? 0} />
        <Stat label="Branches" value={usage?.branches ?? 0} />
        <Stat label="Receipts (30d / all)" value={`${usage?.receipts_30d ?? 0} / ${usage?.receipts_total ?? 0}`} />
        <Stat label="Containers (30d / all)" value={`${usage?.containers_30d ?? 0} / ${usage?.containers_total ?? 0}`} />
        <Stat label="LCL CBM, 30 days" value={num(usage?.cbm_30d)} />
      </div>

      <Card title="Subscription">
        <div className="flex flex-wrap items-center gap-6">
          <div><div className="label">Plan</div>{c.plan ?? "—"}</div>
          <div><div className="label">Monthly fee</div>{c.monthly_fee_usd != null ? usd(c.monthly_fee_usd) : "—"}</div>
          <div><div className="label">Paid until</div><span className={late ? "font-semibold text-coral" : "font-semibold"}>{date(c.paid_until)}{late && " · overdue"}</span></div>
          <div className="ml-auto flex gap-2">
            {[1, 3, 12].map((m) => (
              <form key={m} action={extendSubscription}>
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="months" value={m} />
                <button className="btn-secondary">+{m} {m === 1 ? "month" : "months"}</button>
              </form>
            ))}
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">Extending adds months from today or the current paid-until date, whichever is later. Clients see a banner 5 days before and after the date; suspending is your decision.</p>
      </Card>

      <Card title="Company details">
        <form action={updateClientCompany} className="grid gap-4 sm:grid-cols-3">
          <input type="hidden" name="id" value={c.id} />
          <Field label="Company name"><input name="name" defaultValue={c.name} className="input" required /></Field>
          <Field label="Phone"><input name="phone" defaultValue={c.phone ?? ""} className="input" /></Field>
          <Field label="Email"><input name="email" defaultValue={c.email ?? ""} className="input" /></Field>
          <Field label="Address" className="sm:col-span-2"><input name="address" defaultValue={c.address ?? ""} className="input" /></Field>
          <Field label="TIN"><input name="tin" defaultValue={c.tin ?? ""} className="input" /></Field>
          <Field label="Plan"><input name="plan" defaultValue={c.plan ?? ""} className="input" /></Field>
          <Field label="Monthly fee (USD)"><input name="monthly_fee_usd" type="number" step="0.01" defaultValue={c.monthly_fee_usd ?? ""} className="input" /></Field>
          <Field label="Paid until"><input name="paid_until" type="date" defaultValue={c.paid_until ?? ""} className="input" /></Field>
          <Field label="Internal notes (only you see these)" className="sm:col-span-3"><textarea name="platform_notes" defaultValue={c.platform_notes ?? ""} rows={2} className="input" /></Field>
          <div className="sm:col-span-3"><button className="btn">Save</button></div>
        </form>
      </Card>

      <Card title={`Users (${users.length})`}>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last sign-in</th><th>Reset password</th><th></th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.banned ? "opacity-50" : ""}>
                  <td>{u.full_name}{u.banned && <span className="ml-2 text-xs text-coral">blocked</span>}</td>
                  <td>{u.email}</td>
                  <td className="capitalize">{u.role}</td>
                  <td>{dateTime(u.last_sign_in)}</td>
                  <td>
                    <form action={resetUserPassword} className="flex gap-2">
                      <input type="hidden" name="company_id" value={c.id} />
                      <input type="hidden" name="user_id" value={u.id} />
                      <input name="password" minLength={8} placeholder="New password" className="input w-36" required />
                      <button className="btn-secondary">Set</button>
                    </form>
                  </td>
                  <td>
                    <form action={setUserBlocked}>
                      <input type="hidden" name="company_id" value={c.id} />
                      <input type="hidden" name="user_id" value={u.id} />
                      <input type="hidden" name="block" value={String(!u.banned)} />
                      <button className="text-xs text-brand-600 hover:underline">{u.banned ? "Unblock" : "Block"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={addCompanyUser} className="mt-4 grid grid-cols-2 items-end gap-2 border-t border-slate-100 pt-4 md:grid-cols-5">
          <input type="hidden" name="company_id" value={c.id} />
          <Field label="Full name"><input name="full_name" className="input" required /></Field>
          <Field label="Email"><input name="email" type="email" className="input" required /></Field>
          <Field label="Temp password"><input name="password" minLength={8} className="input" required /></Field>
          <Field label="Role"><select name="role" className="input">{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field>
          <button className="btn">Add user</button>
        </form>
      </Card>
    </div>
  );
}
