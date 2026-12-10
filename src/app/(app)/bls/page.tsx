import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { flashParams, safeQ, type SP } from "@/lib/flash";
import { date, num, usd } from "@/lib/format";
import { BL_STAGES, BL_STAGE_LABEL, PAD_LABEL, padReadiness, type BlStage } from "@/lib/export";
import { Badge, Card, Empty, Field, Flash, PageHeader } from "@/components/ui";
import { createBl } from "./actions";

export default async function BlList({ searchParams }: { searchParams: SP }) {
  const { error, ok, params } = await flashParams(searchParams);
  const q = typeof params.q === "string" ? safeQ(params.q) : "";
  const stage = typeof params.stage === "string" ? params.stage : "";
  const supabase = await createClient();
  let query = supabase.from("v_bl_summary").select("*").order("created_at", { ascending: false }).limit(200);
  if (q) query = query.or(`bl_no.ilike.%${q}%,booking_no.ilike.%${q}%,vessel.ilike.%${q}%,shipping_line.ilike.%${q}%`);
  if (stage) query = query.eq("stage", stage);
  else if (!q) query = query.neq("stage", "arrived");
  const { data: bls } = await query;

  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title="Export shipments (BL)" subtitle="Master BL → booking → containers → charges → on board → sailed → documents to Dar" />
      <Flash error={error} ok={ok} />
      <Card title="New shipment / master BL">
        <form action={createBl} className="grid grid-cols-2 items-end gap-2 md:grid-cols-8">
          <Field label="Master BL no." className="col-span-2"><input name="bl_no" className="input font-mono uppercase" required placeholder="MEDU1234567" /></Field>
          <Field label="Booking no."><input name="booking_no" className="input font-mono" /></Field>
          <Field label="Shipping line"><input name="shipping_line" className="input" /></Field>
          <Field label="Vessel"><input name="vessel" className="input" /></Field>
          <Field label="Port of loading"><input name="port_of_loading" className="input" placeholder="Nansha" /></Field>
          <Field label="ETD"><input name="etd" type="date" className="input" /></Field>
          <Field label="ETA Dar"><input name="eta" type="date" className="input" /></Field>
          <p className="col-span-2 text-xs text-slate-500 md:col-span-6">Don&apos;t have the BL number yet? Use the booking number for now and update it when the shipping line issues the BL.</p>
          <div className="col-span-2 flex justify-end"><button className="btn">Create shipment</button></div>
        </form>
      </Card>
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="BL, booking, vessel or line" className="input max-w-xs" />
        <select name="stage" defaultValue={stage} className="input max-w-48">
          <option value="">Open (not arrived)</option>
          {BL_STAGES.map((s) => <option key={s} value={s}>{BL_STAGE_LABEL[s]}</option>)}
        </select>
        <button className="btn-secondary">Filter</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>BL / booking</th><th>Line · vessel</th><th>POL</th><th>ETD</th><th>ETA</th><th className="num">Cntrs</th><th className="num">CBM</th><th>Stage</th><th>Docs / PAD</th><th className="num">Margin</th></tr>
          </thead>
          <tbody>
            {bls?.map((b) => {
              const r = padReadiness(b);
              return (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td>
                    <Link href={`/bls/${b.id}`} className="font-mono font-medium text-brand-600 hover:underline">{b.bl_no}</Link>
                    {b.booking_no && <div className="font-mono text-xs text-slate-500">bkg {b.booking_no}</div>}
                  </td>
                  <td>{b.shipping_line ?? "—"}<div className="text-xs text-slate-500">{[b.vessel, b.voyage].filter(Boolean).join(" / ")}</div></td>
                  <td>{b.port_of_loading ?? "—"}</td>
                  <td>{date(b.etd)}</td>
                  <td>{date(b.eta)}</td>
                  <td className="num">{b.container_count}<div className="text-xs text-slate-500">{b.lcl_count} LCL · {b.fcl_count} FCL</div></td>
                  <td className="num">{num(b.total_cbm)}</td>
                  <td><Badge value={b.stage} label={BL_STAGE_LABEL[b.stage as BlStage]} /></td>
                  <td>
                    {b.pad_status === "not_started"
                      ? <span className={`text-xs ${r.ready ? "text-emerald-700" : "text-amber-800"}`}>{r.ready ? "Ready to send" : `${r.missing.length} missing`}</span>
                      : <Badge value={b.pad_status} label={PAD_LABEL[b.pad_status]} />}
                  </td>
                  <td className={`num ${Number(b.margin_usd) < 0 ? "text-coral" : ""}`}>{Number(b.export_cost_usd) > 0 ? usd(b.margin_usd) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!bls?.length && <Empty>No shipments</Empty>}
      </div>
    </div>
  );
}
