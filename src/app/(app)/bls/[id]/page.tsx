import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { flashParams, type SP } from "@/lib/flash";
import { date, dateTime, num, usd } from "@/lib/format";
import { BL_STAGES, BL_STAGE_LABEL, CHARGE_TYPES, CURRENCIES, PAD_LABEL, RELEASE_LABEL, padReadiness, stageIndex, type BlStage } from "@/lib/export";
import { Badge, Card, Empty, Field, Flash, PageHeader } from "@/components/ui";
import {
  addCharge, assignContainers, deleteCharge, recordPad, removeContainer, sendToDar, setBlStage,
  toggleChargePaid, updateBooking, updateContainerPort, updateRelease,
} from "../actions";
import { BlDocs } from "./Docs";

/** ISO → value for <input type="datetime-local"> in Dar es Salaam time */
const dtLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 3 * 3600e3);
  return d.toISOString().slice(0, 16);
};
const nowLocal = () => dtLocal(new Date().toISOString());

const NEXT_HELP: Record<BlStage, string> = {
  draft: "Enter the shipping line booking (booking number, vessel, cut-offs), then confirm the booking.",
  booked: "Add the stuffed and sealed containers to this BL, then mark them gated in at the port.",
  gated_in: "When the shipping line confirms loading, record the shipped-on-board date.",
  on_board: "Record the actual departure (ATD). Containers move to In transit.",
  sailed: "Hand documents to the Dar team for pre-arrival declaration. The Dar team marks arrival.",
  arrived: "Vessel arrived in Dar. Customs clearance continues per container.",
};

export default async function BlDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const { error, ok } = await flashParams(searchParams);
  const me = await requireProfile();
  const supabase = await createClient();
  const { data: bl } = await supabase.from("v_bl_summary").select("*").eq("id", id).maybeSingle();
  if (!bl) notFound();

  const [{ data: containers }, { data: unassigned }, { data: charges }] = await Promise.all([
    supabase.from("v_container_summary").select("*").eq("bl_id", id).order("container_no"),
    supabase.from("v_container_summary").select("*").is("bl_id", null).in("status", ["stuffing", "stuffed"]).order("created_at"),
    supabase.from("export_charges").select("*, container:containers(container_no)").eq("bl_id", id).order("created_at"),
  ]);
  const stage = bl.stage as BlStage;
  const cur = stageIndex(stage);
  const next = BL_STAGES[cur + 1] as BlStage | undefined;
  const prev = BL_STAGES[cur - 1] as BlStage | undefined;
  const pad = padReadiness(bl);
  const canAddContainers = cur < stageIndex("on_board");
  const fcl = (containers ?? []).filter((c) => c.mode === "FCL").map((c) => ({ id: c.id, container_no: c.container_no, fcl_customer_name: c.fcl_customer_name }));

  const steps: { label: string; done: boolean; when?: string | null }[] = [
    { label: "Booked", done: cur >= 1, when: bl.booked_at },
    { label: "Containers", done: Number(bl.container_count) > 0, when: null },
    { label: "Gated in", done: cur >= 2, when: bl.gated_in_at },
    { label: "On board", done: cur >= 3, when: bl.on_board_date },
    { label: "Sailed", done: cur >= 4, when: bl.sailed_at },
    { label: "BL released", done: !!bl.has_release, when: bl.telex_released_at ?? bl.obl_dispatched_at },
    { label: "Docs to Dar", done: bl.pad_status !== "not_started", when: bl.docs_sent_at },
    { label: "PAD lodged", done: bl.pad_status === "lodged", when: bl.pad_lodged_at },
    { label: "Arrived Dar", done: cur >= 5, when: bl.arrived_at },
  ];

  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader
        title={`BL ${bl.bl_no}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge value={stage} label={BL_STAGE_LABEL[stage]} />
            <Badge value={bl.pad_status} label={PAD_LABEL[bl.pad_status]} />
            {[bl.shipping_line, [bl.vessel, bl.voyage].filter(Boolean).join(" / "), bl.port_of_loading && `${bl.port_of_loading} → ${bl.port_of_discharge}`].filter(Boolean).join(" · ")}
          </span>
        }
        actions={<Link href={`/print/packing-list/bl/${bl.id}`} target="_blank" className="btn-secondary">Combined packing list</Link>}
      />
      <Flash error={error} ok={ok} />

      {/* Progress */}
      <Card>
        <ol className="mb-4 grid grid-cols-3 gap-2 text-xs sm:grid-cols-5 lg:grid-cols-9">
          {steps.map((s) => (
            <li key={s.label} className={`rounded-md px-2 py-1.5 ${s.done ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500"}`}>
              <div className="font-medium">{s.label}</div>
              <div className="opacity-75">{s.done ? (s.when ? date(s.when) : "✓") : "—"}</div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <p className="mr-auto max-w-xl text-sm text-slate-600"><span className="font-medium text-ink">Next: </span>{NEXT_HELP[stage]}</p>
          {next && next !== "arrived" && (
            <form action={setBlStage} className="flex items-end gap-2">
              <input type="hidden" name="id" value={bl.id} />
              <input type="hidden" name="stage" value={next} />
              <input type="hidden" name="direction" value="forward" />
              {next === "on_board" && <Field label="Shipped on board"><input type="date" name="on_board_date" defaultValue={new Date().toISOString().slice(0, 10)} className="input" /></Field>}
              {next === "sailed" && <Field label="Sailed (ATD)"><input type="datetime-local" name="sailed_at" defaultValue={nowLocal()} className="input" /></Field>}
              <button className="btn">{next === "booked" ? "Confirm booking" : next === "gated_in" ? "Mark all gated in" : next === "on_board" ? "Loaded on vessel" : "Vessel sailed"}</button>
            </form>
          )}
          {next === "arrived" && <Link href="/prearrival" className="btn-secondary">Open Dar pre-arrival</Link>}
          {prev && (
            <form action={setBlStage}>
              <input type="hidden" name="id" value={bl.id} />
              <input type="hidden" name="stage" value={prev} />
              <input type="hidden" name="direction" value="back" />
              <button className="btn-secondary">Undo: back to {BL_STAGE_LABEL[prev]}</button>
            </form>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Booking */}
        <Card title="Shipping line booking" className="lg:col-span-2">
          <form action={updateBooking} className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <input type="hidden" name="id" value={bl.id} />
            <Field label="Master BL no."><input name="bl_no" defaultValue={bl.bl_no} className="input font-mono uppercase" required /></Field>
            <Field label="Booking no."><input name="booking_no" defaultValue={bl.booking_no ?? ""} className="input font-mono" /></Field>
            <Field label="Booking date"><input name="booking_date" type="date" defaultValue={bl.booking_date ?? ""} className="input" /></Field>
            <Field label="Shipping line"><input name="shipping_line" defaultValue={bl.shipping_line ?? ""} className="input" placeholder="MSC, Maersk, CMA CGM…" /></Field>
            <Field label="Vessel"><input name="vessel" defaultValue={bl.vessel ?? ""} className="input" /></Field>
            <Field label="Voyage"><input name="voyage" defaultValue={bl.voyage ?? ""} className="input" /></Field>
            <Field label="Port of loading"><input name="port_of_loading" defaultValue={bl.port_of_loading ?? ""} className="input" placeholder="Nansha, Ningbo, Nhava Sheva…" /></Field>
            <Field label="Port of discharge"><input name="port_of_discharge" defaultValue={bl.port_of_discharge} className="input" /></Field>
            <Field label="ETD"><input name="etd" type="date" defaultValue={bl.etd ?? ""} className="input" /></Field>
            <Field label="ETA Dar"><input name="eta" type="date" defaultValue={bl.eta ?? ""} className="input" /></Field>
            <Field label="SI cut-off"><input name="si_cutoff" type="datetime-local" defaultValue={dtLocal(bl.si_cutoff)} className="input" /></Field>
            <Field label="CY / VGM cut-off"><input name="cy_cutoff" type="datetime-local" defaultValue={dtLocal(bl.cy_cutoff)} className="input" /></Field>
            <Field label="Containers booked"><input name="containers_booked" defaultValue={bl.containers_booked ?? ""} className="input" placeholder="3 x 40HQ" /></Field>
            <Field label="Freight terms">
              <select name="freight_terms" defaultValue={bl.freight_terms} className="input"><option value="prepaid">Prepaid</option><option value="collect">Collect</option></select>
            </Field>
            <Field label="BL release">
              <select name="release_type" defaultValue={bl.release_type} className="input">
                {Object.entries(RELEASE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Notes"><input name="notes" defaultValue={bl.notes ?? ""} className="input" /></Field>
            <div className="col-span-2 flex justify-end md:col-span-4"><button className="btn-secondary">Save booking</button></div>
          </form>
        </Card>

        {/* Summary */}
        <Card title="Shipment summary">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div><dt className="label">Containers</dt><dd className="font-semibold">{bl.container_count} <span className="text-xs font-normal text-slate-500">{bl.container_types}</span></dd></div>
            <div><dt className="label">LCL / FCL</dt><dd className="font-semibold">{bl.lcl_count} / {bl.fcl_count}</dd></div>
            <div><dt className="label">Consignees</dt><dd className="font-semibold">{bl.consignee_count}</dd></div>
            <div><dt className="label">Packages</dt><dd className="font-semibold">{bl.total_packages}</dd></div>
            <div><dt className="label">CBM</dt><dd className="font-semibold">{num(bl.total_cbm)}</dd></div>
            <div><dt className="label">Weight</dt><dd className="font-semibold">{num(bl.total_kg, 0)} kg</dd></div>
            <div className="col-span-2 border-t border-slate-100 pt-3" />
            <div><dt className="label">Revenue</dt><dd className="font-semibold">{usd(bl.revenue_usd)}</dd></div>
            <div><dt className="label">Export costs</dt><dd className="font-semibold">{usd(bl.export_cost_usd)}</dd></div>
            <div className="col-span-2">
              <dt className="label">Margin</dt>
              <dd className={`font-display text-xl font-bold ${Number(bl.margin_usd) < 0 ? "text-coral" : "text-emerald-700"}`}>
                {usd(bl.margin_usd)}
                {Number(bl.revenue_usd) > 0 && <span className="ml-2 text-xs font-normal text-slate-500">{((Number(bl.margin_usd) / Number(bl.revenue_usd)) * 100).toFixed(0)}%</span>}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-slate-500">Revenue = LCL charges of goods loaded + FCL freight. Costs = export charges below.</p>
        </Card>
      </div>

      {/* Containers */}
      <Card title={`Containers on this BL (${containers?.length ?? 0})`}>
        <div className="overflow-x-auto">
          <table className="table min-w-[1100px]">
            <thead>
              <tr><th>Container</th><th>Mode</th><th>Seal</th><th className="num">Pkgs</th><th className="num">CBM</th><th className="num">KG</th><th>Status</th><th>Gate-in · On vessel · VGM kg</th><th></th></tr>
            </thead>
            <tbody>
              {containers?.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/containers/${c.id}`} className="font-mono text-brand-600 hover:underline">{c.container_no}</Link><div className="text-xs text-slate-500">{c.type_code} · {c.branch_code}</div></td>
                  <td><Badge value={c.mode} label={c.mode} />{c.mode === "FCL" && <div className="text-xs text-slate-500">{c.fcl_customer_name}</div>}</td>
                  <td>{c.seal_no ?? <span className="text-coral">missing</span>}</td>
                  <td className="num">{c.total_packages}</td>
                  <td className="num">{num(c.total_cbm)}</td>
                  <td className="num">{num(c.total_kg, 0)}</td>
                  <td><Badge value={c.status} /></td>
                  <td>
                    <form action={updateContainerPort} className="flex items-center gap-1">
                      <input type="hidden" name="bl_id" value={bl.id} />
                      <input type="hidden" name="container_id" value={c.id} />
                      <input type="datetime-local" name="gate_in_at" defaultValue={dtLocal(c.gate_in_at)} className="input w-44 px-2 py-1 text-xs" title="Gate-in at port" />
                      <input type="datetime-local" name="loaded_on_vessel_at" defaultValue={dtLocal(c.loaded_on_vessel_at)} className="input w-44 px-2 py-1 text-xs" title="Loaded on vessel" />
                      <input type="number" name="vgm_kg" step="1" min="0" defaultValue={c.vgm_kg ?? ""} className="input w-24 px-2 py-1 text-xs" placeholder="VGM" title="Verified gross mass (kg)" />
                      <button className="btn-secondary px-2 py-1 text-xs">Save</button>
                    </form>
                  </td>
                  <td>
                    {canAddContainers && !c.loaded_on_vessel_at && ["stuffing", "stuffed"].includes(c.status) && (
                      <form action={removeContainer}>
                        <input type="hidden" name="bl_id" value={bl.id} />
                        <input type="hidden" name="container_id" value={c.id} />
                        <button className="text-xs text-red-600 hover:underline">Remove</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!containers?.length && <Empty>No containers yet — add stuffed containers below</Empty>}
        </div>
        {canAddContainers && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Add containers ({unassigned?.length ?? 0} without a BL)</h3>
            {unassigned?.length ? (
              <form action={assignContainers}>
                <input type="hidden" name="bl_id" value={bl.id} />
                <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
                  <table className="table">
                    <thead><tr><th className="w-8"></th><th>Container</th><th>Mode</th><th>Type</th><th>Origin</th><th>Seal</th><th className="num">CBM</th><th>Status</th></tr></thead>
                    <tbody>
                      {unassigned.map((c) => (
                        <tr key={c.id}>
                          <td><input type="checkbox" name="container_id" value={c.id} /></td>
                          <td className="font-mono">{c.container_no}</td>
                          <td>{c.mode}{c.mode === "FCL" && <span className="text-xs text-slate-500"> · {c.fcl_customer_name}</span>}</td>
                          <td className="font-mono">{c.type_code}</td>
                          <td className="font-mono">{c.branch_code}</td>
                          <td>{c.seal_no ?? <span className="text-xs text-slate-400">—</span>}</td>
                          <td className="num">{num(c.total_cbm)}</td>
                          <td><Badge value={c.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex justify-end"><button className="btn">Add selected to BL {bl.bl_no}</button></div>
              </form>
            ) : <p className="text-sm text-slate-500">All containers already have a BL.</p>}
          </div>
        )}
      </Card>

      {/* Export charges */}
      <Card title="Export charges (origin costs)">
        <div id="charges" className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Charge</th><th>Container</th><th>Vendor</th><th>Invoice</th><th className="num">Amount</th><th className="num">FX</th><th className="num">USD</th><th>Paid</th><th></th></tr></thead>
            <tbody>
              {charges?.map((ch) => (
                <tr key={ch.id}>
                  <td>{ch.charge_type}{ch.notes && <div className="text-xs text-slate-500">{ch.notes}</div>}</td>
                  <td className="font-mono text-xs">{ch.container?.container_no ?? "All"}</td>
                  <td>{ch.vendor ?? "—"}</td>
                  <td className="font-mono text-xs">{ch.invoice_no ?? "—"}</td>
                  <td className="num">{ch.currency} {num(ch.amount)}</td>
                  <td className="num text-xs">{ch.fx_rate ? num(ch.fx_rate, 4) : "—"}</td>
                  <td className="num font-medium">{usd(ch.amount_usd)}</td>
                  <td>
                    <form action={toggleChargePaid}>
                      <input type="hidden" name="bl_id" value={bl.id} />
                      <input type="hidden" name="charge_id" value={ch.id} />
                      <input type="hidden" name="paid" value={String(!ch.paid)} />
                      <button className={`rounded px-2 py-0.5 text-xs ${ch.paid ? "bg-emerald-100 text-emerald-800" : "bg-saffron-soft text-amber-900"}`}>{ch.paid ? `Paid ${date(ch.paid_at)}` : "Unpaid"}</button>
                    </form>
                  </td>
                  <td>
                    <form action={deleteCharge}>
                      <input type="hidden" name="bl_id" value={bl.id} />
                      <input type="hidden" name="charge_id" value={ch.id} />
                      <button className="text-xs text-slate-400 hover:text-red-600" title="Delete">✕</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
            {!!charges?.length && (
              <tfoot>
                <tr className="bg-slate-50 font-semibold">
                  <td colSpan={6} className="px-3 py-2 text-right">Total · unpaid {usd(bl.export_unpaid_usd)}</td>
                  <td className="num px-3 py-2">{usd(bl.export_cost_usd)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
          {!charges?.length && <Empty>No charges yet — add ocean freight, THC, BL fee, seal, trucking…</Empty>}
        </div>
        <form action={addCharge} className="mt-4 grid grid-cols-2 items-end gap-2 border-t border-slate-100 pt-4 md:grid-cols-9">
          <input type="hidden" name="bl_id" value={bl.id} />
          <Field label="Charge" className="col-span-2">
            <input name="charge_type" list="charge-types" className="input" required placeholder="Ocean freight" />
            <datalist id="charge-types">{CHARGE_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
          </Field>
          <Field label="Container">
            <select name="container_id" className="input"><option value="">Whole BL</option>{containers?.map((c) => <option key={c.id} value={c.id}>{c.container_no}</option>)}</select>
          </Field>
          <Field label="Vendor"><input name="vendor" className="input" placeholder="MSC, port, trucker" /></Field>
          <Field label="Invoice no."><input name="invoice_no" className="input" /></Field>
          <Field label="Currency"><select name="currency" className="input">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Amount"><input name="amount" type="number" step="0.01" min="0" className="input" required /></Field>
          <Field label="FX (per 1 USD)"><input name="fx_rate" type="number" step="0.0001" min="0" className="input" placeholder="e.g. 7.25" /></Field>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="paid" /> Paid</label>
            <button className="btn">Add</button>
          </div>
        </form>
      </Card>

      {/* BL release */}
      <Card title={`BL release — ${RELEASE_LABEL[bl.release_type]}`}>
        <form id="release" action={updateRelease} className="grid grid-cols-2 items-end gap-3 md:grid-cols-6">
          <input type="hidden" name="id" value={bl.id} />
          <Field label="Release type">
            <select name="release_type" defaultValue={bl.release_type} className="input">
              {Object.entries(RELEASE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <div className="text-sm"><div className="label">BL draft</div>{bl.bl_draft_at ? dateTime(bl.bl_draft_at) : <span className="text-slate-400">not uploaded</span>}</div>
          <div className="text-sm"><div className="label">BL copy (final)</div>{bl.bl_final_at ? dateTime(bl.bl_final_at) : <span className="text-slate-400">not uploaded</span>}</div>
          {bl.release_type === "telex" && (
            <Field label="Telex released"><input type="datetime-local" name="telex_released_at" defaultValue={dtLocal(bl.telex_released_at)} className="input" /></Field>
          )}
          {bl.release_type === "original" && (
            <>
              <Field label="Courier"><input name="obl_courier" defaultValue={bl.obl_courier ?? ""} className="input" placeholder="DHL, FedEx…" /></Field>
              <Field label="Tracking no."><input name="obl_tracking" defaultValue={bl.obl_tracking ?? ""} className="input font-mono" /></Field>
              <Field label="Dispatched"><input type="date" name="obl_dispatched_at" defaultValue={bl.obl_dispatched_at ?? ""} className="input" /></Field>
              <Field label="Received in Dar"><input type="date" name="obl_received_at" defaultValue={bl.obl_received_at ?? ""} className="input" /></Field>
            </>
          )}
          {bl.release_type !== "telex" && <input type="hidden" name="telex_released_at" value={dtLocal(bl.telex_released_at)} />}
          {bl.release_type !== "original" && (
            <>
              <input type="hidden" name="obl_courier" value={bl.obl_courier ?? ""} />
              <input type="hidden" name="obl_tracking" value={bl.obl_tracking ?? ""} />
              <input type="hidden" name="obl_dispatched_at" value={bl.obl_dispatched_at ?? ""} />
              <input type="hidden" name="obl_received_at" value={bl.obl_received_at ?? ""} />
            </>
          )}
          <button className="btn-secondary">Save release</button>
          <p className="col-span-2 text-xs text-slate-500 md:col-span-6">
            Uploading a BL draft, BL copy or telex release below fills these dates automatically. Status: {bl.has_release ? <span className="font-medium text-emerald-700">released</span> : <span className="font-medium text-amber-800">not yet released</span>}.
          </p>
        </form>
      </Card>

      {/* Documents + hand-over */}
      <Card title="Documents for pre-arrival declaration">
        <div id="docs" className="space-y-6">
          <div className={`rounded-lg border p-4 ${pad.ready ? "border-emerald-200 bg-emerald-50" : "border-saffron/40 bg-saffron-soft/50"}`}>
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              {pad.items.map((i) => (
                <span key={i.key} className={i.ok ? "text-emerald-800" : "text-amber-900"}>
                  {i.ok ? "✓" : "○"} {i.label}{"note" in i && i.note ? <span className="text-xs opacity-75"> ({i.note})</span> : null}
                </span>
              ))}
              <span className={pad.release.ok ? "text-emerald-800" : "text-slate-500"}>{pad.release.ok ? "✓" : "○"} {pad.release.label} <span className="text-xs opacity-75">({pad.release.note})</span></span>
            </div>
            {bl.pad_status === "not_started" ? (
              <form action={sendToDar} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="id" value={bl.id} />
                <button className="btn" disabled={!pad.ready && me.role !== "admin"}>Send documents to Dar team</button>
                {!pad.ready && me.role === "admin" && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="override" /> send anyway (admin)</label>}
                {!pad.ready && <span className="text-xs text-amber-900">Missing: {pad.missing.join(", ")}</span>}
              </form>
            ) : (
              <div className="flex flex-wrap items-end gap-3 text-sm">
                <span>Sent to Dar {dateTime(bl.docs_sent_at)}.</span>
                <form action={recordPad} className="flex items-end gap-2">
                  <input type="hidden" name="id" value={bl.id} />
                  <Field label="PAD / TANCIS reference"><input name="pad_reference" defaultValue={bl.pad_reference ?? ""} className="input font-mono" /></Field>
                  <Field label="Lodged"><input type="datetime-local" name="pad_lodged_at" defaultValue={dtLocal(bl.pad_lodged_at) || nowLocal()} className="input" /></Field>
                  <button className="btn-secondary">{bl.pad_status === "lodged" ? "Update" : "Record PAD"}</button>
                </form>
              </div>
            )}
          </div>
          <BlDocs blId={bl.id} containerIds={(containers ?? []).map((c) => c.id)} fcl={fcl} />
        </div>
      </Card>
    </div>
  );
}
