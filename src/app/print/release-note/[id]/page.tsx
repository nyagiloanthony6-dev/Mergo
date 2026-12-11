import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date, dateTime, num, STATUS_LABEL } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { CompanyContact } from "../../PackingList";
import { BranchBlock, BRANCH_COLS } from "@/components/BranchBlock";

export default async function ReleaseNotePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireProfile();
  const supabase = await createClient();
  const { data: n } = await supabase.from("release_notes").select("*").eq("id", id).maybeSingle();
  if (!n) notFound();
  const [{ data: r }, { data: items }, { data: ship }] = await Promise.all([
    supabase.from("v_receipt_summary").select("*").eq("id", n.receipt_id).single(),
    supabase.from("lcl_receipt_items").select("item_name, packages, cbm, weight_kg, container:containers(container_no)").eq("receipt_id", n.receipt_id).order("created_at"),
    supabase.from("v_shipments").select("container_nos, bl_nos, vessel, voyage, eta").eq("kind", "LCL").eq("id", n.receipt_id).maybeSingle(),
  ]);
  const cancelled = n.status === "cancelled";
  const [{ data: pickup }, { data: origin }] = await Promise.all([
    n.pickup_branch_id
      ? supabase.from("branches").select(BRANCH_COLS).eq("id", n.pickup_branch_id).maybeSingle()
      : supabase.from("branches").select(BRANCH_COLS).eq("kind", "destination").eq("active", true).order("created_at").limit(1).maybeSingle(),
    supabase.from("branches").select(BRANCH_COLS).eq("id", r?.branch_id ?? "").maybeSingle(),
  ]);

  return (
    <div className="relative mx-auto max-w-2xl">
      {cancelled && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-black text-red-500/20 -rotate-12">CANCELLED</div>}
      <div className="mb-4 flex items-start justify-between border-b-2 border-ink pb-3">
        <div><div className="text-lg font-bold">{me.company.name}</div><CompanyContact company={me.company} /></div>
        <div className="text-right">
          <div className="text-lg font-bold">RELEASE NOTE</div>
          <div className="font-mono text-base">{n.note_no}</div>
          <div className="text-slate-500">Issued {dateTime(n.issued_at)}</div>
        </div>
      </div>

      <div className="mb-4 flex items-center justify-between rounded-lg border-2 border-dashed border-slate-400 p-4">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Verification code</div>
          <div className="font-mono text-3xl font-bold tracking-[0.3em]">{n.verify_code}</div>
        </div>
        <div className="text-right">
          {Number(n.balance_at_issue) > 0
            ? <div className="rounded border-2 border-amber-600 px-3 py-1 text-sm font-bold text-amber-700">BALANCE DUE AT ISSUE</div>
            : <div className="rounded border-2 border-emerald-700 px-3 py-1 text-lg font-bold tracking-wide text-emerald-700">PAID IN FULL</div>}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <BranchBlock title="Collect your goods at" branch={pickup} highlight />
        <BranchBlock title="Shipped from" branch={origin} />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1">
        <div><span className="text-slate-500">Customer:</span> <b>{r?.customer_name}</b></div>
        <div><span className="text-slate-500">Phone:</span> {formatPhone(r?.customer_phone)}</div>
        <div><span className="text-slate-500">Receipt:</span> <span className="font-mono">{r?.receipt_no}</span> ({r?.branch_name})</div>
        <div><span className="text-slate-500">Received:</span> {date(r?.received_at)}</div>
        <div><span className="text-slate-500">Container:</span> <span className="font-mono">{ship?.container_nos ?? "—"}</span></div>
        <div><span className="text-slate-500">BL:</span> <span className="font-mono">{ship?.bl_nos ?? "—"}</span></div>
        <div><span className="text-slate-500">Vessel:</span> {[ship?.vessel, ship?.voyage].filter(Boolean).join(" / ") || "—"}</div>
        <div><span className="text-slate-500">ETA Dar:</span> {date(ship?.eta)}</div>
        <div className="col-span-2"><span className="text-slate-500">Status when printed:</span> {STATUS_LABEL[r?.stage ?? ""] ?? r?.stage}</div>
      </div>

      <table className="mb-4 w-full border-collapse [&_td]:border-b [&_td]:border-slate-200 [&_td]:py-1 [&_th]:border-b-2 [&_th]:border-slate-400 [&_th]:py-1 [&_th]:text-left">
        <thead><tr><th>Goods</th><th className="text-right">Packages</th><th className="text-right">CBM</th><th className="text-right">KG</th></tr></thead>
        <tbody>
          {items?.map((i, k) => (
            <tr key={k}><td>{i.item_name}</td><td className="text-right">{i.packages}</td><td className="text-right">{num(i.cbm, 3)}</td><td className="text-right">{num(i.weight_kg)}</td></tr>
          ))}
          <tr className="font-semibold"><td>Total</td><td className="text-right">{r?.total_packages}</td><td className="text-right">{num(r?.total_cbm, 3)}</td><td className="text-right">{num(r?.total_kg)}</td></tr>
        </tbody>
      </table>

      <div className="mb-6 rounded-md bg-slate-50 p-3">
        <div className="text-xs uppercase tracking-wide text-slate-500">Authorised to collect</div>
        <div className="font-semibold">{n.authorized_name || r?.customer_name}</div>
        <div className="text-sm">{[n.authorized_id && `ID: ${n.authorized_id}`, n.authorized_phone && `Phone: ${n.authorized_phone}`].filter(Boolean).join(" · ") || "Bring a valid ID (NIDA, passport or driving licence)."}</div>
      </div>

      <ol className="mb-8 list-decimal space-y-1 pl-5 text-xs text-slate-600">
        <li>This note authorises collection of the goods above at <b>{pickup?.name ?? "our warehouse"}</b> <b>after the cargo has arrived and been offloaded</b>.</li>
        <li>Present this note (printed or on your phone) with the verification code and a valid ID.</li>
        <li>Check arrival status online with your receipt number and phone before coming.</li>
        <li>Count your packages before leaving the warehouse. Claims after collection cannot be accepted.</li>
      </ol>

      <div className="grid grid-cols-3 gap-8 text-xs">
        <div className="border-t border-slate-400 pt-1">Issued by</div>
        <div className="border-t border-slate-400 pt-1">Released by (warehouse)</div>
        <div className="border-t border-slate-400 pt-1">Collected by (signature)</div>
      </div>
    </div>
  );
}
