import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { CompanyContact } from "../../PackingList";
import { BranchBlock, BRANCH_COLS, BRANCH_COLS_LANG } from "@/components/BranchBlock";
import { PrintActions } from "@/components/PrintActions";
import { createClient } from "@/lib/supabase/server";
import type { SP } from "@/lib/flash";
import { dateTime, num, usd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { L } from "@/lib/receipt-i18n";
import { baseUrl } from "@/lib/base-url";

export default async function ReceiptPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const sp = await searchParams;
  const isNew = sp.new === "1";
  const me = await requireProfile();
  const supabase = await createClient();
  const { data: r } = await supabase.from("v_receipt_summary").select("*").eq("id", id).maybeSingle();
  if (!r) notFound();
  const [{ data: items }, { data: origin }, { data: pickup }] = await Promise.all([
    supabase.from("lcl_receipt_items").select("*, category:cargo_categories(name)").eq("receipt_id", id).order("created_at"),
    supabase.from("branches").select(BRANCH_COLS_LANG).eq("id", r.branch_id).maybeSingle(),
    supabase.from("branches").select(BRANCH_COLS).eq("kind", "destination").eq("active", true).order("created_at").limit(1).maybeSingle(),
  ]);
  const lang = (origin as { receipt_language?: string | null } | null)?.receipt_language ?? null;
  const trackUrl = `${await baseUrl()}/track?receipt=${encodeURIComponent(r.receipt_no)}`;

  const waText = [
    `Hello ${r.customer_name}, ${me.company.name} has received your goods at ${r.branch_name}.`,
    `Receipt: ${r.receipt_no}`,
    ...(items ?? []).map((i) => `• ${i.item_name}: ${i.packages} pkgs, ${num(i.cbm, 3)} CBM, ${num(i.weight_kg)} kg`),
    `Total: ${r.total_packages} pkgs · ${num(r.total_cbm, 3)} CBM · ${num(r.total_kg)} kg`,
    `Charge: ${usd(r.total_charge_usd)} · Paid: ${usd(r.paid_usd)} · Balance: ${usd(r.balance_usd)}`,
    `Track your cargo: ${trackUrl}`,
  ].join("\n");

  return (
    <>
      <PrintActions
        autoPrint={isNew}
        banner={isNew ? `Goods received — receipt ${r.receipt_no} issued.` : undefined}
        whatsapp={{ phone: r.customer_phone, text: waText }}
        links={[
          { href: `/receiving/${r.id}`, label: "Open receipt" },
          ...(Number(r.balance_usd) > 0.009 ? [{ href: `/payments/new?receipt=${r.id}`, label: "Record payment" }] : []),
          { href: "/receiving/new", label: "Receive more goods" },
        ]}
      />
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-start justify-between border-b-2 border-ink pb-3">
          <div><div className="text-lg font-bold">{me.company.name}</div><CompanyContact company={me.company} /></div>
          <div className="text-right">
            <div className="text-lg font-bold"><L k="goods_receipt" lang={lang} /></div>
            <div className="font-mono text-base">{r.receipt_no}</div>
            <div className="text-slate-500">{dateTime(r.received_at)}</div>
          </div>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-3">
          <BranchBlock title={<L k="received_at" lang={lang} inline />} branch={origin} />
          <BranchBlock title={<L k="collect_at" lang={lang} inline />} branch={pickup} />
        </div>
        <div className="mb-4 grid grid-cols-2 gap-3">
          <div><div className="text-xs text-slate-500"><L k="customer" lang={lang} inline /></div><b>{r.customer_name}</b></div>
          <div><div className="text-xs text-slate-500"><L k="phone" lang={lang} inline /></div>{formatPhone(r.customer_phone)}</div>
        </div>
        <table className="mb-4 w-full border-collapse align-top [&_td]:border-b [&_td]:border-slate-200 [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5 [&_th]:border-b-2 [&_th]:border-slate-400 [&_th]:py-1 [&_th]:text-left [&_th]:align-bottom">
          <thead>
            <tr>
              <th><L k="item" lang={lang} /></th>
              <th className="text-right"><L k="packages" lang={lang} /></th>
              <th className="text-right"><L k="cbm" lang={lang} /></th>
              <th className="text-right"><L k="kg" lang={lang} /></th>
              <th><L k="charged_by" lang={lang} /></th>
              <th className="text-right"><L k="amount" lang={lang} /></th>
            </tr>
          </thead>
          <tbody>
            {items?.map((i) => (
              <tr key={i.id}>
                <td>{i.item_name}<div className="text-xs text-slate-500">{i.category?.name}</div></td>
                <td className="text-right">{i.packages}</td><td className="text-right">{num(i.cbm, 3)}</td><td className="text-right">{num(i.weight_kg)}</td>
                <td className="text-xs">{num(i.chargeable_qty, 3)} {i.basis_applied} × {usd(i.rate_usd)}{i.special_rate_id && " (special)"}</td>
                <td className="text-right">{usd(i.charge_usd)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td><L k="total" lang={lang} inline /></td>
              <td className="text-right">{r.total_packages}</td><td className="text-right">{num(r.total_cbm, 3)}</td><td className="text-right">{num(r.total_kg)}</td><td /><td />
            </tr>
          </tbody>
        </table>
        <div className="ml-auto w-72 space-y-1">
          {Number(r.discount_usd) > 0 && <div className="flex justify-between text-slate-600"><span><L k="discount" lang={lang} inline /></span><span>−{usd(r.discount_usd)}</span></div>}
          <div className="flex justify-between"><span><L k="total" lang={lang} inline /></span><b>{usd(r.total_charge_usd)}</b></div>
          <div className="flex justify-between"><span><L k="paid" lang={lang} inline /></span><span>{usd(r.paid_usd)}</span></div>
          <div className="flex justify-between border-t border-slate-300 pt-1"><span><L k="balance" lang={lang} inline /></span><b>{usd(r.balance_usd)}</b></div>
        </div>
        <p className="mt-8 text-xs text-slate-500"><L k="keep_receipt" lang={lang} /> <span className="block">{trackUrl}</span></p>
        <div className="mt-10 grid grid-cols-2 gap-10 text-xs">
          <div className="border-t border-slate-400 pt-1"><L k="received_by" lang={lang} /></div>
          <div className="border-t border-slate-400 pt-1"><L k="customer_signature" lang={lang} /></div>
        </div>
      </div>
    </>
  );
}
