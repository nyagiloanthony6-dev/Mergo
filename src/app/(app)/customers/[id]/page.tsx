import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireProfile } from "@/lib/auth";
import { flashParams, type SP } from "@/lib/flash";
import { addSpecialRate, endSpecialRate } from "../actions";
import { date, num, usd } from "@/lib/format";
import { Badge, Card, Empty, Field, Flash, PageHeader, Stat } from "@/components/ui";
import { formatPhone } from "@/lib/phone";

export default async function CustomerDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const { error, ok } = await flashParams(searchParams);
  const me = await requireProfile();
  const canPrice = ["admin", "finance"].includes(me.role);
  const supabase = await createClient();
  const { data: c } = await supabase.from("customers").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const [{ data: receipts }, { data: fcl }, { data: specials }, { data: categories }, { data: branches }, { data: stdRates }] = await Promise.all([
    supabase.from("v_receipt_summary").select("*").eq("customer_id", id).order("received_at", { ascending: false }),
    supabase.from("v_container_summary").select("*").eq("fcl_customer_id", id).order("created_at", { ascending: false }),
    supabase.from("customer_rates").select("*, category:cargo_categories(name), branch:branches(code)").eq("customer_id", id).order("created_at", { ascending: false }),
    supabase.from("cargo_categories").select("id, name").eq("active", true).order("name"),
    supabase.from("branches").select("id, code").eq("active", true).eq("kind", "origin").order("code"),
    supabase.from("category_rates").select("*").lte("effective_from", new Date().toISOString().slice(0, 10)).order("effective_from", { ascending: false }),
  ]);
  const discountGiven = (receipts ?? []).reduce((s, r) => s + Number(r.discount_usd ?? 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  const stdFor = (categoryId: string, branchId: string | null) => {
    const rows = (stdRates ?? []).filter((r) => r.category_id === categoryId && (!branchId || r.branch_id === branchId));
    if (!rows.length) return "—";
    const fmt = (r: { rate_cbm: number | null; rate_kg: number | null; rate_pcs: number | null }) =>
      [r.rate_cbm != null && `${usd(r.rate_cbm)}/CBM`, r.rate_kg != null && `${usd(r.rate_kg)}/KG`, r.rate_pcs != null && `${usd(r.rate_pcs)}/pc`].filter(Boolean).join(" · ");
    return branchId ? fmt(rows[0]) : fmt(rows[0]) + (new Set(rows.map((r) => r.branch_id)).size > 1 ? " (varies by branch)" : "");
  };
  const lclBalance = (receipts ?? []).reduce((s, r) => s + Number(r.balance_usd), 0);
  const lclCbm = (receipts ?? []).reduce((s, r) => s + Number(r.total_cbm), 0);

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title={c.name} subtitle={<span className="font-mono">{formatPhone(c.phone)}</span>} />
      <Flash error={error} ok={ok} />
      <div className="grid gap-4 sm:grid-cols-5">
        <Stat label="LCL receipts" value={receipts?.length ?? 0} />
        <Stat label="LCL volume" value={`${num(lclCbm)} CBM`} />
        <Stat label="FCL containers" value={fcl?.length ?? 0} />
        <Stat label="LCL balance due" value={usd(lclBalance)} />
        <Stat label="Special-rate discount given" value={usd(discountGiven)} />
      </div>

      <Card title="Special rates">
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Category</th><th>Branch</th><th>Special rate</th><th>Standard rate</th><th className="num">Min charge</th><th>Valid</th><th>Notes</th><th></th></tr></thead>
            <tbody>
              {specials?.map((s) => {
                const live = s.active && s.valid_from <= today && (!s.valid_to || s.valid_to >= today);
                return (
                  <tr key={s.id} className={live ? "" : "text-slate-400"}>
                    <td>{s.category?.name}</td>
                    <td className="font-mono">{s.branch?.code ?? "All"}</td>
                    <td className="font-medium">
                      {[s.rate_cbm != null && `${usd(s.rate_cbm)}/CBM`, s.rate_kg != null && `${usd(s.rate_kg)}/KG`, s.rate_pcs != null && `${usd(s.rate_pcs)}/pc`].filter(Boolean).join(" · ") || "—"}
                      {s.default_basis && <div className="text-xs font-normal text-slate-500">charged by {s.default_basis}</div>}
                    </td>
                    <td className="text-xs text-slate-500">{stdFor(s.category_id, s.branch_id)}</td>
                    <td className="num">{s.min_charge != null ? usd(s.min_charge) : "std"}</td>
                    <td className="text-xs">{date(s.valid_from)} → {s.valid_to ? date(s.valid_to) : "open"}{!s.active && <div>stopped</div>}{s.active && s.valid_from > today && <div>starts later</div>}</td>
                    <td className="text-xs">{s.notes ?? ""}</td>
                    <td>
                      {canPrice && s.active && (
                        <form action={endSpecialRate}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="customer_id" value={c.id} />
                          <button className="text-xs text-red-600 hover:underline">Stop</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!specials?.length && <Empty>No special rates — this customer pays standard rates</Empty>}
        </div>
        {canPrice ? (
          <form action={addSpecialRate} className="mt-4 grid grid-cols-2 items-end gap-2 border-t border-slate-100 pt-4 md:grid-cols-6">
            <input type="hidden" name="customer_id" value={c.id} />
            <Field label="Category"><select name="category_id" className="input">{categories?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Branch"><select name="branch_id" className="input"><option value="">All branches</option>{branches?.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select></Field>
            <Field label="Per CBM"><input name="rate_cbm" type="number" step="0.01" min="0" className="input" placeholder="e.g. 400" /></Field>
            <Field label="Per KG"><input name="rate_kg" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Per PC"><input name="rate_pcs" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Min charge"><input name="min_charge" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Charge by"><select name="default_basis" className="input"><option value="">Same as standard</option><option>CBM</option><option>KG</option><option>PCS</option></select></Field>
            <Field label="Valid from"><input name="valid_from" type="date" defaultValue={today} className="input" /></Field>
            <Field label="Valid to (optional)"><input name="valid_to" type="date" className="input" /></Field>
            <Field label="Notes / approved by" className="col-span-2"><input name="notes" className="input" placeholder="e.g. Contract 2027, approved by GM" /></Field>
            <button className="btn">Save special rate</button>
            <p className="col-span-2 text-xs text-slate-500 md:col-span-6">Leave a field empty to keep the standard rate for it. Applies automatically to this customer&apos;s goods received on or after &quot;Valid from&quot;. To give the rate on goods already received, set Valid from on or before their receipt date, then press &quot;Re-apply rates&quot; on that receipt.</p>
          </form>
        ) : <p className="mt-3 text-xs text-slate-500">Only admin or finance staff can set special rates.</p>}
      </Card>
      <Card title="LCL receipts">
        <table className="table">
          <thead><tr><th>Receipt</th><th>Date</th><th>Branch</th><th className="num">Pkgs</th><th className="num">CBM</th><th className="num">Charge</th><th className="num">Balance</th><th>Stage</th></tr></thead>
          <tbody>
            {receipts?.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/receiving/${r.id}`} className="font-mono text-brand-600 hover:underline">{r.receipt_no}</Link></td>
                <td>{date(r.received_at)}</td><td className="font-mono">{r.branch_code}</td>
                <td className="num">{r.total_packages}</td><td className="num">{num(r.total_cbm, 3)}</td>
                <td className="num">{usd(r.total_charge_usd)}</td><td className="num">{usd(r.balance_usd)}</td>
                <td><Badge value={r.stage} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!receipts?.length && <Empty>No LCL shipments</Empty>}
      </Card>
      <Card title="FCL containers">
        <table className="table">
          <thead><tr><th>Container</th><th>Type</th><th>BL</th><th className="num">Freight</th><th>Status</th><th>Created</th></tr></thead>
          <tbody>
            {fcl?.map((f) => (
              <tr key={f.id}>
                <td><Link href={`/containers/${f.id}`} className="font-mono text-brand-600 hover:underline">{f.container_no}</Link></td>
                <td className="font-mono">{f.type_code}</td><td className="font-mono">{f.bl_no ?? "—"}</td>
                <td className="num">{usd(f.fcl_freight_usd)}</td><td><Badge value={f.status} /></td><td>{date(f.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!fcl?.length && <Empty>No FCL shipments</Empty>}
      </Card>
    </div>
  );
}
