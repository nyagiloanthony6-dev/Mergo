import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { SP } from "@/lib/flash";
import { date, num, STATUS_LABEL, usd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { PAD_LABEL } from "@/lib/export";
import { filtersToSearch, PAYMENT_STATUS_LABEL, readFilters, SHIPMENT_STATUSES, shipmentsQuery, SORTS } from "@/lib/shipments";
import { Badge, Empty, PageHeader, Stat } from "@/components/ui";

const PAGE_SIZE = 50;
const PAY_BADGE: Record<string, string> = { paid: "ok", partial: "stuffing", unpaid: "short", no_charge: "pending" };

export default async function Shipments({ searchParams }: { searchParams: SP }) {
  const f = readFilters(await searchParams);
  const supabase = await createClient();
  const offset = (f.page - 1) * PAGE_SIZE;

  const [{ data: rows, count }, { data: totals }, { data: branches }] = await Promise.all([
    shipmentsQuery(supabase, f, "*", true).range(offset, offset + PAGE_SIZE - 1),
    shipmentsQuery(supabase, f, "cbm, charge_usd, paid_usd, balance_usd").limit(20000),
    supabase.from("branches").select("id, code").eq("kind", "origin").order("code"),
  ]);
  const t = ((totals ?? []) as unknown as { cbm: number; charge_usd: number; paid_usd: number; balance_usd: number }[]).reduce(
    (a, r) => ({ cbm: a.cbm + +r.cbm, charge: a.charge + +r.charge_usd, paid: a.paid + +r.paid_usd, balance: a.balance + Math.max(0, +r.balance_usd) }),
    { cbm: 0, charge: 0, paid: 0, balance: 0 },
  );
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const exportHref = `/shipments/export?${filtersToSearch(f, { page: 1 })}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const list = (rows ?? []) as unknown as Record<string, any>[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shipments"
        subtitle="Every LCL receipt and FCL container — customer, cargo, container, vessel, dates, amounts and payment"
        actions={<a href={exportHref} className="btn-secondary">Export to Excel (CSV)</a>}
      />

      <form className="card grid grid-cols-2 items-end gap-2 p-4 md:grid-cols-6 xl:grid-cols-12">
        <label className="col-span-2 md:col-span-3 xl:col-span-3"><span className="label">Search</span>
          <input name="q" defaultValue={f.q} placeholder="Shipment, customer, phone, container, BL, vessel, goods" className="input" />
        </label>
        <label><span className="label">Type</span>
          <select name="kind" defaultValue={f.kind} className="input"><option value="">LCL + FCL</option><option>LCL</option><option>FCL</option></select>
        </label>
        <label className="xl:col-span-2"><span className="label">Status</span>
          <select name="status" defaultValue={f.status} className="input">
            <option value="">All</option><option value="open">Open (not delivered)</option>
            {SHIPMENT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s] ?? s}</option>)}
          </select>
        </label>
        <label><span className="label">Payment</span>
          <select name="pay" defaultValue={f.pay} className="input">
            <option value="">All</option><option value="owing">Owing (unpaid + partly)</option>
            {Object.entries(PAYMENT_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label><span className="label">Origin</span>
          <select name="branch" defaultValue={f.branch} className="input"><option value="">All</option>{branches?.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select>
        </label>
        <label><span className="label">Received from</span><input type="date" name="from" defaultValue={f.from} className="input" /></label>
        <label><span className="label">to</span><input type="date" name="to" defaultValue={f.to} className="input" /></label>
        <label><span className="label">ETA from</span><input type="date" name="eta_from" defaultValue={f.etaFrom} className="input" /></label>
        <label><span className="label">to</span><input type="date" name="eta_to" defaultValue={f.etaTo} className="input" /></label>
        <label className="xl:col-span-2"><span className="label">Sort</span>
          <select name="sort" defaultValue={f.sort} className="input">{Object.entries(SORTS).map(([v, s]) => <option key={v} value={v}>{s.label}</option>)}</select>
        </label>
        <div className="col-span-2 flex gap-2 md:col-span-1 xl:col-span-2">
          <button className="btn flex-1">Apply</button>
          <Link href="/shipments" className="btn-secondary">Reset</Link>
        </div>
      </form>

      <div className="grid gap-4 sm:grid-cols-5">
        <Stat label="Shipments" value={(count ?? 0).toLocaleString()} />
        <Stat label="Volume" value={`${num(t.cbm)} CBM`} />
        <Stat label="Charged" value={usd(t.charge)} />
        <Stat label="Paid" value={usd(t.paid)} />
        <Stat label="Outstanding" value={usd(t.balance)} href={`/shipments?${filtersToSearch(f, { pay: "owing", page: 1 })}`} />
      </div>

      <div className="card overflow-x-auto">
        <table className="table min-w-[1700px] text-[13px]">
          <thead>
            <tr>
              <th>Shipment</th><th>Customer</th><th>Origin</th><th>Goods</th>
              <th className="num">Pkgs</th><th className="num">CBM</th><th className="num">KG</th>
              <th>Container</th><th>BL / booking</th><th>Line · vessel</th><th>ETD</th><th>ETA</th>
              <th>Status</th><th className="num">Charge</th><th className="num">Paid</th><th className="num">Balance</th><th>Payment</th><th>Release note / order</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.kind + s.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap">
                  <Link href={s.kind === "LCL" ? `/receiving/${s.id}` : `/containers/${s.id}`} className="font-mono font-medium text-brand-600 hover:underline">{s.shipment_no}</Link>
                  <div className="flex items-center gap-1 text-xs text-slate-500"><Badge value={s.kind} label={s.kind} /> {date(s.received_at)}</div>
                </td>
                <td className="whitespace-nowrap">
                  <Link href={`/customers/${s.customer_id}`} className="hover:underline">{s.customer_name}</Link>
                  <div className="font-mono text-xs text-slate-500">{formatPhone(s.customer_phone)}</div>
                </td>
                <td className="font-mono">{s.branch_code}</td>
                <td className="max-w-48 truncate" title={s.goods ?? ""}>{s.goods ?? "—"}</td>
                <td className="num">{num(s.packages, 0)}</td>
                <td className="num">{num(s.cbm, 3)}</td>
                <td className="num">{num(s.kg, 0)}</td>
                <td className="whitespace-nowrap">
                  {s.container_nos ? <><span className="font-mono">{s.container_nos}</span><div className="text-xs text-slate-500">{s.container_types}{s.seal_nos && ` · seal ${s.seal_nos}`}</div></> : <span className="text-xs text-slate-400">awaiting loading</span>}
                </td>
                <td className="whitespace-nowrap">
                  {s.bl_nos ? <Link href={`/bls/${s.bl_id}`} className="font-mono text-brand-600 hover:underline">{s.bl_nos}</Link> : <span className="text-xs text-slate-400">—</span>}
                  {s.booking_no && <div className="font-mono text-xs text-slate-500">bkg {s.booking_no}</div>}
                </td>
                <td className="whitespace-nowrap">{s.shipping_line ?? "—"}<div className="text-xs text-slate-500">{[s.vessel, s.voyage].filter(Boolean).join(" / ")}</div></td>
                <td className="whitespace-nowrap">{date(s.etd)}{s.sailed_at && <div className="text-xs text-emerald-700">sailed {date(s.sailed_at)}</div>}</td>
                <td className="whitespace-nowrap">{date(s.eta)}{s.arrived_at && <div className="text-xs text-emerald-700">arrived {date(s.arrived_at)}</div>}</td>
                <td className="whitespace-nowrap">
                  <Badge value={s.status} />
                  {s.pad_status && s.pad_status !== "not_started" && <div className="mt-0.5 text-xs text-slate-500">{PAD_LABEL[s.pad_status]}</div>}
                </td>
                <td className="num whitespace-nowrap">{usd(s.charge_usd)}{Number(s.discount_usd) > 0 && <div className="text-xs text-amber-800">−{usd(s.discount_usd)} special</div>}</td>
                <td className="num">{usd(s.paid_usd)}</td>
                <td className={`num font-medium ${Number(s.balance_usd) > 0.009 ? "text-coral" : "text-emerald-700"}`}>{usd(s.balance_usd)}</td>
                <td><Badge value={PAY_BADGE[s.payment_status] ?? "pending"} label={PAYMENT_STATUS_LABEL[s.payment_status] ?? s.payment_status} /></td>
                <td className="whitespace-nowrap text-xs">{s.release_note_no && !s.release_no && <div className="font-mono text-emerald-700">{s.release_note_no}</div>}{s.release_no && <div className="font-mono">{s.release_no}</div>}{s.delivered_at ? <span className="text-emerald-700">delivered {date(s.delivered_at)}</span> : !s.release_no && "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty>No shipments match these filters</Empty>}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-500">Page {f.page} of {pages} · {(count ?? 0).toLocaleString()} shipments</span>
          <div className="flex gap-2">
            {f.page > 1 && <Link href={`/shipments?${filtersToSearch(f, { page: f.page - 1 })}`} className="btn-secondary">← Previous</Link>}
            {f.page < pages && <Link href={`/shipments?${filtersToSearch(f, { page: f.page + 1 })}`} className="btn-secondary">Next →</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
