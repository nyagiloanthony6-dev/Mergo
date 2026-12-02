import Link from "next/link";
import { requireSuperAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { flashParams, safeQ, type SP } from "@/lib/flash";
import { date, num, usd } from "@/lib/format";
import { Badge, Empty, Flash, PageHeader, Stat } from "@/components/ui";

export default async function AdminHome({ searchParams }: { searchParams: SP }) {
  await requireSuperAdmin();
  const { error, ok, params } = await flashParams(searchParams);
  const q = typeof params.q === "string" ? safeQ(params.q) : "";
  const status = typeof params.status === "string" ? params.status : "";

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return <Flash error="SUPABASE_SERVICE_ROLE_KEY is not configured — the platform console needs it." />;
  }
  const db = createAdminClient();
  const { data: all } = await db.from("v_platform_company_usage").select("*").order("created_at", { ascending: false });
  const today = new Date().toISOString().slice(0, 10);
  const rows = (all ?? []).filter(
    (c) => (!status || (status === "overdue" ? c.status === "active" && c.paid_until && c.paid_until < today : c.status === status)) &&
      (!q || `${c.name} ${c.phone ?? ""} ${c.email ?? ""}`.toLowerCase().includes(q.toLowerCase())),
  );
  const active = (all ?? []).filter((c) => c.status === "active");
  const pending = (all ?? []).filter((c) => c.status === "pending").length;
  const overdue = active.filter((c) => c.paid_until && c.paid_until < today).length;
  const mrr = active.reduce((s, c) => s + Number(c.monthly_fee_usd ?? 0), 0);

  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title="Client companies" subtitle="Every cargo company using Mergo" actions={<Link href="/admin/companies/new" className="btn">+ New company</Link>} />
      <Flash error={error} ok={ok} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Active companies" value={active.length} href="/admin?status=active" />
        <Stat label="Awaiting approval" value={pending} href="/admin?status=pending" />
        <Stat label="Overdue subscriptions" value={overdue} href="/admin?status=overdue" />
        <Stat label="Monthly revenue (active)" value={usd(mrr)} />
        <Stat label="Containers, last 30 days" value={active.reduce((s, c) => s + Number(c.containers_30d), 0)} />
      </div>
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Company, phone or email" className="input max-w-xs" />
        <select name="status" defaultValue={status} className="input max-w-44">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending approval</option>
          <option value="suspended">Suspended</option>
          <option value="overdue">Overdue (active)</option>
        </select>
        <button className="btn-secondary">Filter</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>Company</th><th>Status</th><th>Plan</th><th className="num">Fee / mo</th><th>Paid until</th><th className="num">Users</th><th className="num">Receipts 30d</th><th className="num">CBM 30d</th><th className="num">Containers 30d</th><th>Last activity</th></tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const late = c.status === "active" && c.paid_until && c.paid_until < today;
              return (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td>
                    <Link href={`/admin/companies/${c.id}`} className="font-medium text-brand-600 hover:underline">{c.name}</Link>
                    <div className="text-xs text-slate-500">{[c.phone, c.email].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td><Badge value={c.status === "active" ? "ok" : c.status === "pending" ? "stuffing" : "short"} label={c.status} /></td>
                  <td>{c.plan ?? "—"}</td>
                  <td className="num">{c.monthly_fee_usd != null ? usd(c.monthly_fee_usd) : "—"}</td>
                  <td className={late ? "font-semibold text-coral" : ""}>{date(c.paid_until)}{late && " · overdue"}</td>
                  <td className="num">{c.users}</td>
                  <td className="num">{c.receipts_30d}</td>
                  <td className="num">{num(c.cbm_30d)}</td>
                  <td className="num">{c.containers_30d}</td>
                  <td>{date(c.last_activity)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <Empty>No companies found</Empty>}
      </div>
    </div>
  );
}
