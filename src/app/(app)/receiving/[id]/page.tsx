import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { flashParams, type SP } from "@/lib/flash";
import { date, dateTime, num, tzs, usd } from "@/lib/format";
import { Badge, Card, Field, Flash, PageHeader } from "@/components/ui";
import { addItem, cancelReleaseNote, deleteItem, issueReleaseNote, repriceReceipt } from "../actions";
import { formatPhone as fmtPhone } from "@/lib/phone";
import { requireProfile } from "@/lib/auth";
import { formatPhone } from "@/lib/phone";

export default async function ReceiptDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const { error, ok } = await flashParams(searchParams);
  const me = await requireProfile();
  const supabase = await createClient();
  const { data: r } = await supabase.from("v_receipt_summary").select("*").eq("id", id).maybeSingle();
  if (!r) notFound();

  const [{ data: items }, { data: payments }, { data: categories }, { data: notes }, { data: pickups }] = await Promise.all([
    supabase
      .from("lcl_receipt_items")
      .select("*, category:cargo_categories(name), container:containers(id, container_no, status)")
      .eq("receipt_id", id)
      .order("created_at"),
    supabase.from("payments").select("*").eq("receipt_id", id).order("paid_at"),
    supabase.from("cargo_categories").select("id, name").eq("active", true).order("name"),
    supabase.from("release_notes").select("*, pickup:branches(name)").eq("receipt_id", id).order("issued_at", { ascending: false }),
    supabase.from("branches").select("id, name").eq("kind", "destination").eq("active", true).order("created_at"),
  ]);
  const activeNote = notes?.find((n) => n.status !== "cancelled");
  const fullyPaid = Number(r.balance_usd) <= 0.009;
  const editable = !r.release_no;

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title={`Receipt ${r.receipt_no}`}
        subtitle={<>{r.customer_name} · {formatPhone(r.customer_phone)} · {r.branch_name} · {dateTime(r.received_at)}</>}
        actions={
          <>
            <Link href={`/print/receipt/${r.id}`} target="_blank" className="btn-secondary">Print receipt</Link>
            <Link href={`/payments/new?receipt=${r.id}`} className="btn-secondary">Record payment</Link>
            <Link href={`/customers/${r.customer_id}`} className="btn-secondary">Customer</Link>
            {editable && ["admin", "finance"].includes(me.role) && (
              <form action={repriceReceipt}>
                <input type="hidden" name="receipt_id" value={r.id} />
                <button className="btn-secondary" title="Recalculate with current standard and special rates">Re-apply rates</button>
              </form>
            )}
          </>
        }
      />
      <Flash error={error} ok={ok} />

      <div className="grid gap-4 sm:grid-cols-5">
        <div className="card p-4"><div className="label">Stage</div><Badge value={r.stage} /></div>
        <div className="card p-4"><div className="label">Packages / CBM / KG</div><div className="font-medium tabular-nums">{r.total_packages} · {num(r.total_cbm, 3)} · {num(r.total_kg)}</div></div>
        <div className="card p-4">
          <div className="label">Charge</div><div className="text-lg font-semibold">{usd(r.total_charge_usd)}</div>
          {Number(r.discount_usd) !== 0 && <div className="text-xs text-amber-800">{Number(r.discount_usd) > 0 ? "special rate discount" : "special rate surcharge"} {usd(Math.abs(Number(r.discount_usd)))}</div>}
        </div>
        <div className="card p-4"><div className="label">Paid</div><div className="text-lg font-semibold">{usd(r.paid_usd)}</div></div>
        <div className="card p-4"><div className="label">Balance</div><div className={`text-lg font-semibold ${Number(r.balance_usd) > 0 ? "text-red-700" : "text-emerald-700"}`}>{usd(r.balance_usd)}</div></div>
      </div>

      <Card title="Items">
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Item</th><th>Category</th><th className="num">CBM</th><th className="num">KG</th><th className="num">Pcs</th><th className="num">Pkgs</th><th>Charged by</th><th className="num">Charge</th><th>Container</th><th>Dar tally</th><th></th></tr>
            </thead>
            <tbody>
              {items?.map((i) => (
                <tr key={i.id}>
                  <td>{i.item_name}{i.hs_code && <div className="text-xs text-slate-500">HS {i.hs_code}</div>}</td>
                  <td>{i.category?.name}</td>
                  <td className="num">{num(i.cbm, 3)}</td>
                  <td className="num">{num(i.weight_kg)}</td>
                  <td className="num">{i.pieces}</td>
                  <td className="num">{i.packages}</td>
                  <td className="text-xs">
                    {num(i.chargeable_qty, 3)} {i.basis_applied} × {usd(i.rate_usd)}
                    {i.special_rate_id && <span className="ml-1 rounded bg-saffron-soft px-1 text-amber-900">special</span>}
                    {i.special_rate_id && i.standard_rate_usd != null && Number(i.standard_rate_usd) !== Number(i.rate_usd) && <div className="text-slate-400">standard {usd(i.standard_rate_usd)}</div>}
                  </td>
                  <td className="num font-medium">
                    {usd(i.charge_usd)}
                    {Number(i.discount_usd) > 0 && <div className="text-xs font-normal text-slate-400 line-through">{usd(i.standard_charge_usd)}</div>}
                  </td>
                  <td>{i.container ? <Link href={`/containers/${i.container.id}`} className="font-mono text-brand-600 hover:underline">{i.container.container_no}</Link> : <span className="text-slate-400">awaiting</span>}</td>
                  <td>{i.tally_status !== "pending" ? <><Badge value={i.tally_status} />{i.location && <div className="text-xs text-slate-500">{i.location}</div>}</> : "—"}</td>
                  <td>
                    {editable && !i.container && (
                      <form action={deleteItem}>
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="receipt_id" value={r.id} />
                        <button className="text-xs text-red-600 hover:underline">Delete</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editable && (
          <form action={addItem} className="mt-4 grid grid-cols-2 items-end gap-2 border-t border-slate-100 pt-4 md:grid-cols-9">
            <input type="hidden" name="receipt_id" value={r.id} />
            <Field label="Item name" className="col-span-2"><input name="item_name" className="input" required /></Field>
            <Field label="Category" className="col-span-2">
              <select name="category_id" className="input">{categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </Field>
            <Field label="CBM"><input name="cbm" type="number" step="0.001" min="0" className="input" /></Field>
            <Field label="KG"><input name="weight_kg" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Pcs"><input name="pieces" type="number" min="0" className="input" /></Field>
            <Field label="Pkgs"><input name="packages" type="number" min="0" defaultValue="1" className="input" /></Field>
            <button className="btn">Add item</button>
          </form>
        )}
      </Card>

      <Card title="Payments" actions={<Link href={`/payments/new?receipt=${r.id}`} className="text-sm text-brand-600 hover:underline">+ Record payment</Link>}>
        {payments?.length ? (
          <table className="table">
            <thead><tr><th>No</th><th>Date</th><th>Side</th><th>Method</th><th className="num">Amount</th><th className="num">FX</th><th className="num">USD</th></tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/print/payment/${p.id}`} target="_blank" className="font-mono text-brand-600 hover:underline" title="Print payment receipt">{p.payment_no}</Link></td><td>{date(p.paid_at)}</td><td className="capitalize">{p.side}</td><td>{p.method ?? "—"}</td>
                  <td className="num">{p.currency === "TZS" ? tzs(p.amount) : usd(p.amount)}</td>
                  <td className="num">{p.fx_rate ? num(p.fx_rate) : "—"}</td>
                  <td className="num">{usd(p.amount_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-sm text-slate-500">No payments yet.</p>}
      </Card>

      <span id="release-note" />
      <Card title="Release note (customer pickup authorisation)">
        {activeNote ? (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="text-sm">
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-semibold">{activeNote.note_no}</span>
                <Badge value={activeNote.status === "used" ? "delivered" : "ok"} label={activeNote.status === "used" ? "used" : "valid"} />
              </div>
              <div className="mt-1 text-slate-600">
                Verification code <span className="font-mono font-semibold tracking-widest">{activeNote.verify_code}</span> · issued {dateTime(activeNote.issued_at)}
                {activeNote.used_at && <> · used {dateTime(activeNote.used_at)}</>}
              </div>
              <div className="text-slate-600">Pickup: {activeNote.pickup?.name ?? "—"}</div>
              <div className="text-slate-600">Collector: {activeNote.authorized_name || r.customer_name}{activeNote.authorized_id && ` · ID ${activeNote.authorized_id}`}{activeNote.authorized_phone && ` · ${activeNote.authorized_phone}`}</div>
              {Number(activeNote.balance_at_issue) > 0 && <div className="text-xs text-coral">Issued by admin with balance {usd(activeNote.balance_at_issue)}</div>}
              {!fullyPaid && activeNote.status === "issued" && <div className="mt-1 text-xs text-coral">Warning: shipment now has a balance of {usd(r.balance_usd)} — the warehouse will not release until it is paid.</div>}
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <Link href={`/print/release-note/${activeNote.id}`} target="_blank" className="btn">Print release note</Link>
              <a
                target="_blank"
                className="btn-secondary"
                href={`https://wa.me/${r.customer_phone}?text=${encodeURIComponent(
                  `Hello ${r.customer_name}, your shipment ${r.receipt_no} is fully paid.\nRelease note: ${activeNote.note_no}\nVerification code: ${activeNote.verify_code}\nCollect at ${activeNote.pickup?.name ?? "our Dar es Salaam warehouse"} with your ID when the cargo arrives.\n— ${me.company.name}`,
                )}`}
              >
                Send on WhatsApp
              </a>
              {activeNote.status === "issued" && (
                <form action={cancelReleaseNote} className="flex gap-1">
                  <input type="hidden" name="id" value={activeNote.id} />
                  <input type="hidden" name="receipt_id" value={r.id} />
                  <input name="reason" placeholder="Reason to cancel" className="input w-40 py-1.5 text-xs" />
                  <button className="btn-danger">Cancel</button>
                </form>
              )}
            </div>
          </div>
        ) : r.release_no ? (
          <p className="text-sm text-slate-500">Goods already released without a release note.</p>
        ) : (
          <form action={issueReleaseNote} className="grid grid-cols-2 items-end gap-2 md:grid-cols-6">
            <input type="hidden" name="receipt_id" value={r.id} />
            <p className={`col-span-2 text-sm md:col-span-6 ${fullyPaid ? "text-emerald-700" : "text-slate-600"}`}>
              {fullyPaid
                ? "Fully paid — issue a release note so the customer can collect the goods at the Dar warehouse once they arrive."
                : `A release note can be issued once the balance of ${usd(r.balance_usd)} is paid.`}
            </p>
            <Field label="Collector name (optional)"><input name="authorized_name" placeholder={r.customer_name} className="input" /></Field>
            <Field label="Collector ID no."><input name="authorized_id" placeholder="NIDA / passport" className="input" /></Field>
            <Field label="Collector phone"><input name="authorized_phone" placeholder={fmtPhone(r.customer_phone)} className="input" /></Field>
            {pickups && pickups.length > 1 ? (
              <Field label="Pickup warehouse">
                <select name="pickup_branch_id" className="input">{pickups.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              </Field>
            ) : (
              <>{pickups?.[0] && <input type="hidden" name="pickup_branch_id" value={pickups[0].id} />}<Field label="Note"><input name="notes" className="input" /></Field></>
            )}
            <div className="col-span-2 flex items-center gap-2">
              {!fullyPaid && me.role === "admin" && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="override" /> issue with balance (admin)</label>}
              <button className="btn" disabled={!fullyPaid && me.role !== "admin"}>Issue release note</button>
            </div>
          </form>
        )}
        {!!notes?.filter((n) => n.status === "cancelled").length && (
          <ul className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
            {notes.filter((n) => n.status === "cancelled").map((n) => <li key={n.id}><span className="font-mono">{n.note_no}</span> cancelled {dateTime(n.cancelled_at)} — {n.cancel_reason}</li>)}
          </ul>
        )}
      </Card>

      {r.release_no && (
        <Card title="Release">
          <p className="text-sm">Release order <span className="font-mono">{r.release_no}</span> issued {dateTime(r.released_at)}{r.delivered_at && <> · delivered {dateTime(r.delivered_at)}</>}</p>
        </Card>
      )}
      {r.notes && <p className="text-sm text-slate-600">Notes: {r.notes}</p>}
    </div>
  );
}
