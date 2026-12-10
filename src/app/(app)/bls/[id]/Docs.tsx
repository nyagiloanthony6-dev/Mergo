import { createClient } from "@/lib/supabase/server";
import { dateTime, num } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { DOC_LABEL } from "@/lib/export";
import { deleteDocument, uploadDocument } from "../../containers/actions";

type Doc = { id: string; doc_type: string; file_name: string; file_path: string; uploaded_at: string; receipt_id: string | null; container_id: string | null; note: string | null; url?: string };

function FileList({ docs, back }: { docs: Doc[]; back: string }) {
  if (!docs.length) return null;
  return (
    <ul className="mt-1 space-y-0.5">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center gap-2 text-xs">
          <a href={d.url} target="_blank" className="truncate text-brand-600 hover:underline">{d.file_name}</a>
          <span className="shrink-0 text-slate-400">{dateTime(d.uploaded_at)}</span>
          <form action={deleteDocument} className="shrink-0">
            <input type="hidden" name="id" value={d.id} />
            <input type="hidden" name="back" value={back} />
            <button className="text-slate-400 hover:text-red-600" title="Remove">✕</button>
          </form>
        </li>
      ))}
    </ul>
  );
}

function Upload({ blId, docType, back, receiptId, containerId, compact }: { blId: string; docType: string; back: string; receiptId?: string; containerId?: string; compact?: boolean }) {
  return (
    <form action={uploadDocument} className="flex items-center gap-2">
      {containerId ? <input type="hidden" name="container_id" value={containerId} /> : <input type="hidden" name="bl_id" value={blId} />}
      {receiptId && <input type="hidden" name="receipt_id" value={receiptId} />}
      <input type="hidden" name="doc_type" value={docType} />
      <input type="hidden" name="back" value={back} />
      <input type="file" name="file" multiple required className={`text-xs ${compact ? "w-44" : "w-56"}`} accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.doc,.docx" />
      <button className="btn-secondary px-3 py-1 text-xs">Upload</button>
    </form>
  );
}

const Tick = ({ ok }: { ok: boolean }) => (
  <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${ok ? "bg-emerald-600 text-white" : "border border-slate-300 text-transparent"}`}>✓</span>
);

/** Document checklist for one BL: shipping docs + a commercial invoice per consignee. */
export async function BlDocs({ blId, containerIds, fcl }: { blId: string; containerIds: string[]; fcl: { id: string; container_no: string; fcl_customer_name: string | null }[] }) {
  const supabase = await createClient();
  const back = `/bls/${blId}#docs`;
  const ids = containerIds.length ? containerIds : ["00000000-0000-0000-0000-000000000000"];

  const [{ data: raw }, { data: items }] = await Promise.all([
    supabase.from("documents").select("*").or(`bl_id.eq.${blId},container_id.in.(${ids.join(",")})`).order("uploaded_at"),
    supabase
      .from("lcl_receipt_items")
      .select("receipt_id, cbm, packages, receipt:lcl_receipts(receipt_no, customer:customers(name, phone))")
      .in("container_id", ids),
  ]);
  const docs: Doc[] = await Promise.all(
    (raw ?? []).map(async (d) => {
      const { data } = await supabase.storage.from("documents").createSignedUrl(d.file_path, 3600);
      return { ...(d as Doc), url: data?.signedUrl };
    }),
  );

  // consignees (LCL receipts on this BL)
  const receipts = new Map<string, { receipt_no: string; name: string; phone: string; cbm: number; packages: number }>();
  for (const i of (items ?? []) as any[]) {
    const r = receipts.get(i.receipt_id) ?? { receipt_no: i.receipt?.receipt_no, name: i.receipt?.customer?.name, phone: i.receipt?.customer?.phone, cbm: 0, packages: 0 };
    r.cbm += Number(i.cbm);
    r.packages += Number(i.packages);
    receipts.set(i.receipt_id, r);
  }

  const shippingDocs = ["booking_confirmation", "bl_draft", "bill_of_lading", "telex_release", "original_bl", "packing_list", "certificate_of_origin", "export_declaration", "vgm", "charge_invoice", "pre_arrival_declaration", "other"];
  const byType = (t: string) => docs.filter((d) => d.doc_type === t && !d.receipt_id && (t !== "commercial_invoice"));
  const invoicesFor = (receiptId: string) => docs.filter((d) => d.doc_type === "commercial_invoice" && d.receipt_id === receiptId);
  const fclInvoices = (containerId: string) => docs.filter((d) => d.doc_type === "commercial_invoice" && d.container_id === containerId);
  const generalInvoices = docs.filter((d) => d.doc_type === "commercial_invoice" && !d.receipt_id && !fcl.some((f) => f.id === d.container_id));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Shipping documents</h3>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          <li className="flex items-start gap-3 p-3">
            <Tick ok={containerIds.length > 0} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Packing list <span className="text-xs font-normal text-slate-500">— generated by Mergo from loaded goods</span></div>
              <a href={`/print/packing-list/bl/${blId}`} target="_blank" className="text-xs text-brand-600 hover:underline">Open combined packing list</a>
            </div>
          </li>
          {shippingDocs.map((t) => {
            const list = byType(t);
            return (
              <li key={t} className="flex items-start gap-3 p-3">
                <Tick ok={list.length > 0} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{DOC_LABEL[t]}</div>
                  <FileList docs={list} back={back} />
                </div>
                <Upload blId={blId} docType={t} back={back} compact />
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Commercial invoices &amp; packing lists per consignee</h3>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {[...receipts.entries()].map(([rid, r]) => (
            <li key={rid} className="flex items-start gap-3 p-3">
              <Tick ok={invoicesFor(rid).length > 0} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{r.name} <span className="font-mono text-xs font-normal text-slate-500">{r.receipt_no}</span></div>
                <div className="text-xs text-slate-500">{formatPhone(r.phone)} · {r.packages} pkgs · {num(r.cbm, 3)} CBM</div>
                <FileList docs={invoicesFor(rid)} back={back} />
              </div>
              <Upload blId={blId} docType="commercial_invoice" receiptId={rid} back={back} compact />
            </li>
          ))}
          {fcl.map((f) => (
            <li key={f.id} className="flex items-start gap-3 p-3">
              <Tick ok={fclInvoices(f.id).length > 0} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{f.fcl_customer_name} <span className="font-mono text-xs font-normal text-slate-500">FCL {f.container_no}</span></div>
                <FileList docs={fclInvoices(f.id)} back={back} />
              </div>
              <Upload blId={blId} docType="commercial_invoice" containerId={f.id} back={back} compact />
            </li>
          ))}
          {!receipts.size && !fcl.length && <li className="p-3 text-sm text-slate-500">Add containers to list the consignees.</li>}
          <li className="flex items-start gap-3 bg-slate-50 p-3">
            <span className="h-5 w-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Combined / other invoices</div>
              <FileList docs={generalInvoices} back={back} />
            </div>
            <Upload blId={blId} docType="commercial_invoice" back={back} compact />
          </li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">
          Upload one commercial invoice per consignee so the Dar team can value each consignment. Several files can be selected at once. Accepted: PDF, images, Excel, Word.
        </p>
      </div>
    </div>
  );
}

