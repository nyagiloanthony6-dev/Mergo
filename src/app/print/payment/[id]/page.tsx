import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { CompanyContact } from "../../PackingList";
import { BranchBlock, BRANCH_COLS, BRANCH_COLS_LANG } from "@/components/BranchBlock";
import { PrintActions } from "@/components/PrintActions";
import { createClient } from "@/lib/supabase/server";
import type { SP } from "@/lib/flash";
import { dateTime, num, tzs, usd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { L } from "@/lib/receipt-i18n";

type BranchRow = Record<string, string | null> & { receipt_language?: string | null };

export default async function PaymentReceipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const sp = await searchParams;
  const isNew = sp.new === "1";
  const me = await requireProfile();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("payments")
    .select("*, customer:customers(name, phone), receipt:lcl_receipts(id, receipt_no, branch_id, total_charge_usd), container:containers(id, container_no, branch_id, fcl_freight_usd)")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();

  const forReceipt = !!p.receipt;
  const shipmentNo = forReceipt ? p.receipt.receipt_no : p.container?.container_no;
  const charge = Number(forReceipt ? p.receipt.total_charge_usd : p.container?.fcl_freight_usd ?? 0);
  const originBranchId = forReceipt ? p.receipt.branch_id : p.container?.branch_id;

  const [{ data: all }, { data: cashier }, { data: branch }, { data: releaseNote }] = await Promise.all([
    supabase.from("payments").select("id, amount_usd, created_at")
      .eq(forReceipt ? "receipt_id" : "container_id", forReceipt ? p.receipt.id : p.container.id)
      .order("created_at"),
    supabase.from("profiles").select("full_name").eq("id", p.created_by ?? "").maybeSingle(),
    p.side === "origin"
      ? supabase.from("branches").select(BRANCH_COLS_LANG).eq("id", originBranchId).maybeSingle()
      : supabase.from("branches").select(BRANCH_COLS_LANG).eq("kind", "destination").eq("active", true).order("created_at").limit(1).maybeSingle(),
    forReceipt ? supabase.from("release_notes").select("note_no").eq("receipt_id", p.receipt.id).neq("status", "cancelled").maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const idx = (all ?? []).findIndex((x) => x.id === p.id);
  const paidToDate = (all ?? []).slice(0, idx + 1).reduce((s, x) => s + Number(x.amount_usd), 0);
  const balanceAfter = Math.round((charge - paidToDate) * 100) / 100;
  const fullyPaid = balanceAfter <= 0.009;
  const lang = (branch as BranchRow | null)?.receipt_language ?? null;
  const amountText = p.currency === "TZS" ? tzs(p.amount) : usd(p.amount);
  const shipmentHref = forReceipt ? `/receiving/${p.receipt.id}` : `/containers/${p.container.id}`;

  const waText = [
    `Hello ${p.customer?.name}, ${me.company.name} confirms your payment.`,
    `Payment receipt: ${p.payment_no}`,
    `Shipment: ${shipmentNo}`,
    `Amount: ${amountText}${p.currency === "TZS" ? ` (${usd(p.amount_usd)} at ${num(p.fx_rate)})` : ""}`,
    `Balance: ${usd(Math.max(balanceAfter, 0))}${fullyPaid ? " — PAID IN FULL" : ""}`,
  ].join("\n");

  return (
    <>
      <PrintActions
        autoPrint={isNew}
        banner={isNew ? `Payment ${p.payment_no} recorded${fullyPaid ? " — shipment is fully paid" : ""}.` : undefined}
        whatsapp={p.customer?.phone ? { phone: p.customer.phone, text: waText } : null}
        links={[
          { href: shipmentHref, label: `Open ${shipmentNo}` },
          ...(forReceipt && fullyPaid && !releaseNote ? [{ href: `${shipmentHref}#release-note`, label: "Issue release note", primary: true }] : []),
        ]}
      />
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-start justify-between border-b-2 border-ink pb-3">
          <div><div className="text-lg font-bold">{me.company.name}</div><CompanyContact company={me.company} /></div>
          <div className="text-right">
            <div className="text-lg font-bold"><L k="payment_receipt" lang={lang} /></div>
            <div className="font-mono text-base">{p.payment_no}</div>
            <div className="text-slate-500">{dateTime(p.paid_at)}</div>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <div><div className="text-xs text-slate-500"><L k="received_from" lang={lang} inline /></div><b>{p.customer?.name}</b> · {formatPhone(p.customer?.phone)}</div>
            <div><div className="text-xs text-slate-500"><L k="for_shipment" lang={lang} inline /></div><span className="font-mono">{shipmentNo}</span> {forReceipt ? "(LCL)" : "(FCL)"}</div>
            <div><div className="text-xs text-slate-500"><L k="method" lang={lang} inline /></div>{p.method ?? "—"}{p.reference && <> · <L k="reference" lang={lang} inline />: <span className="font-mono">{p.reference}</span></>}</div>
          </div>
          <BranchBlock title={p.side === "origin" ? "Paid at origin" : "Paid in Tanzania"} branch={branch as never} />
        </div>

        <div className="mb-5 flex items-center justify-between rounded-lg border-2 border-ink p-4">
          <div>
            <div className="text-xs text-slate-500"><L k="amount_paid" lang={lang} inline /></div>
            <div className="font-display text-3xl font-bold">{amountText}</div>
            {p.currency === "TZS" && <div className="text-sm text-slate-600"><L k="exchange_rate" lang={lang} inline />: {num(p.fx_rate)} TZS = 1 USD → <b>{usd(p.amount_usd)}</b></div>}
          </div>
          {fullyPaid && <div className="rounded border-2 border-emerald-700 px-3 py-1 text-center text-lg font-bold tracking-wide text-emerald-700"><L k="paid_in_full" lang={lang} /></div>}
        </div>

        <div className="ml-auto mb-8 w-80 space-y-1">
          <div className="flex justify-between"><span><L k="total_charge" lang={lang} inline /></span><span>{usd(charge)}</span></div>
          <div className="flex justify-between"><span><L k="paid_to_date" lang={lang} inline /></span><span>{usd(paidToDate)}</span></div>
          <div className="flex justify-between border-t border-slate-300 pt-1"><span><L k="balance_after" lang={lang} inline /></span><b>{usd(Math.max(balanceAfter, 0))}</b></div>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-10 text-xs">
          <div className="border-t border-slate-400 pt-1"><L k="cashier" lang={lang} />{cashier?.full_name && <div className="font-medium text-ink">{cashier.full_name}</div>}</div>
          <div className="border-t border-slate-400 pt-1"><L k="customer_signature" lang={lang} /></div>
        </div>
      </div>
    </>
  );
}
