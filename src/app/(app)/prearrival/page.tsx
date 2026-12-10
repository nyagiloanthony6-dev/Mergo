import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { flashParams, type SP } from "@/lib/flash";
import { date, dateTime, num } from "@/lib/format";
import { BL_STAGE_LABEL, PAD_LABEL, RELEASE_LABEL, padReadiness, type BlStage } from "@/lib/export";
import { Badge, Card, Empty, Field, Flash, PageHeader } from "@/components/ui";
import { recordPad, setBlStage } from "../bls/actions";

const dtLocal = (iso: string | null | undefined) => (iso ? new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(0, 16) : "");

export default async function PreArrival({ searchParams }: { searchParams: SP }) {
  const { error, ok } = await flashParams(searchParams);
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("v_bl_summary")
    .select("*")
    .or("pad_status.neq.not_started,stage.in.(on_board,sailed)")
    .neq("stage", "arrived")
    .order("eta", { ascending: true, nullsFirst: false });
  const today = new Date().toISOString().slice(0, 10);
  const back = "/prearrival";

  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title="Pre-arrival (Dar)" subtitle="Shipments on the water: documents received from origin, pre-arrival declaration, arrival" />
      <Flash error={error} ok={ok} />
      {rows?.length ? (
        rows.map((b) => {
          const r = padReadiness(b);
          const days = b.eta ? Math.round((new Date(b.eta).getTime() - new Date(today).getTime()) / 864e5) : null;
          return (
            <Card
              key={b.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/bls/${b.id}#docs`} className="font-mono text-brand-600 hover:underline">BL {b.bl_no}</Link>
                  <Badge value={b.stage} label={BL_STAGE_LABEL[b.stage as BlStage]} />
                  <Badge value={b.pad_status} label={PAD_LABEL[b.pad_status]} />
                  <span className="font-normal text-slate-500">{b.shipping_line} · {[b.vessel, b.voyage].filter(Boolean).join(" / ")}</span>
                </span>
              }
              actions={
                <span className={`text-sm font-semibold ${days !== null && days <= 3 ? "text-coral" : "text-ink"}`}>
                  ETA {date(b.eta)}{days !== null && <span className="ml-1 font-normal text-slate-500">({days < 0 ? `${-days} days late` : days === 0 ? "today" : `in ${days} days`})</span>}
                </span>
              }
            >
              <div className="grid gap-4 md:grid-cols-4">
                <div className="text-sm">
                  <div className="label">Cargo</div>
                  {b.container_count} containers ({b.container_types})<br />
                  {b.consignee_count} consignees · {b.total_packages} pkgs · {num(b.total_cbm)} CBM
                </div>
                <div className="text-sm">
                  <div className="label">Documents</div>
                  <ul className="space-y-0.5 text-xs">
                    {r.items.map((i) => <li key={i.key} className={i.ok ? "text-emerald-700" : "text-amber-800"}>{i.ok ? "✓" : "○"} {i.label}</li>)}
                    <li className={r.release.ok ? "text-emerald-700" : "text-slate-500"}>{r.release.ok ? "✓" : "○"} {RELEASE_LABEL[b.release_type]}{b.release_type === "original" && b.obl_tracking && ` · ${b.obl_courier ?? ""} ${b.obl_tracking}`}</li>
                  </ul>
                  <Link href={`/bls/${b.id}#docs`} className="text-xs text-brand-600 hover:underline">Open documents</Link> ·{" "}
                  <a href={`/print/packing-list/bl/${b.id}`} target="_blank" className="text-xs text-brand-600 hover:underline">Packing list</a>
                </div>
                <div className="text-sm md:col-span-2">
                  <div className="label">Pre-arrival declaration</div>
                  {b.docs_sent_at && <div className="mb-2 text-xs text-slate-500">Docs received from origin {dateTime(b.docs_sent_at)}</div>}
                  <form action={recordPad} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="back" value={back} />
                    <Field label="PAD / TANCIS ref."><input name="pad_reference" defaultValue={b.pad_reference ?? ""} className="input w-44 font-mono" /></Field>
                    <Field label="Lodged"><input type="datetime-local" name="pad_lodged_at" defaultValue={dtLocal(b.pad_lodged_at)} className="input" /></Field>
                    <button className="btn-secondary">{b.pad_status === "lodged" ? "Update" : "Record PAD"}</button>
                  </form>
                  {b.stage === "sailed" && (
                    <form action={setBlStage} className="mt-3 flex items-end gap-2">
                      <input type="hidden" name="id" value={b.id} />
                      <input type="hidden" name="stage" value="arrived" />
                      <input type="hidden" name="direction" value="forward" />
                      <input type="hidden" name="back" value={back} />
                      <Field label="Vessel arrived (ATA)"><input type="datetime-local" name="arrived_at" defaultValue={dtLocal(new Date().toISOString())} className="input" /></Field>
                      <button className="btn">Mark arrived in Dar</button>
                    </form>
                  )}
                </div>
              </div>
            </Card>
          );
        })
      ) : (
        <div className="card"><Empty>No shipments on the water. BLs appear here once loaded on board or when origin sends the documents.</Empty></div>
      )}
    </div>
  );
}
