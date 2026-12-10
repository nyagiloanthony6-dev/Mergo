import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { readFilters, shipmentsQuery, PAYMENT_STATUS_LABEL } from "@/lib/shipments";
import { STATUS_LABEL } from "@/lib/format";
import { formatPhone } from "@/lib/phone";

const COLUMNS: [string, string][] = [
  ["kind", "Type"], ["shipment_no", "Shipment no."], ["received_at", "Received / created"],
  ["customer_name", "Customer"], ["customer_phone", "Phone"], ["branch_name", "Origin"], ["goods", "Goods"],
  ["packages", "Packages"], ["cbm", "CBM"], ["kg", "KG"],
  ["container_nos", "Container(s)"], ["container_types", "Size"], ["seal_nos", "Seal"],
  ["bl_nos", "BL"], ["booking_no", "Booking"], ["shipping_line", "Shipping line"], ["vessel", "Vessel"], ["voyage", "Voyage"],
  ["port_of_loading", "POL"], ["etd", "ETD"], ["eta", "ETA"], ["sailed_at", "Sailed"], ["arrived_at", "Arrived"],
  ["status", "Status"], ["pad_status", "PAD"], ["charge_usd", "Charge USD"], ["discount_usd", "Discount USD"],
  ["paid_usd", "Paid USD"], ["balance_usd", "Balance USD"], ["payment_status", "Payment"],
  ["release_note_no", "Release note"], ["release_no", "Release order"], ["delivered_at", "Delivered"],
];

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));

  const f = readFilters(Object.fromEntries(request.nextUrl.searchParams));
  const { data, error } = await shipmentsQuery(supabase, f).limit(20000);
  if (error) return new NextResponse(error.message, { status: 400 });

  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  const lines = [COLUMNS.map(([, h]) => h).join(",")];
  for (const r of rows) {
    lines.push(
      COLUMNS.map(([k]) => {
        let v = r[k];
        if (k === "customer_phone") v = formatPhone(v as string);
        if (k === "status") v = STATUS_LABEL[v as string] ?? v;
        if (k === "payment_status") v = PAYMENT_STATUS_LABEL[v as string] ?? v;
        if ((k.endsWith("_at")) && v) v = String(v).slice(0, 16).replace("T", " ");
        return cell(v);
      }).join(","),
    );
  }
  const name = `shipments-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
  });
}
