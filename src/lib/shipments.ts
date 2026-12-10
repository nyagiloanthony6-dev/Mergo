import type { SupabaseClient } from "@supabase/supabase-js";
import { safeQ } from "@/lib/flash";
import { phoneSearchDigits } from "@/lib/phone";

export const SHIPMENT_STATUSES = [
  "received", "partially_loaded", "loaded", "stuffing", "stuffed", "in_transit", "arrived",
  "under_customs", "cleared", "offloaded", "released", "delivered", "empty_returned",
];
export const PAYMENT_STATUS_LABEL: Record<string, string> = { paid: "Paid", partial: "Partly paid", unpaid: "Unpaid", no_charge: "No charge" };

export type ShipmentFilters = {
  q: string; kind: string; status: string; pay: string; branch: string;
  from: string; to: string; etaFrom: string; etaTo: string; sort: string; page: number;
};

export function readFilters(p: Record<string, string | string[] | undefined>): ShipmentFilters {
  const g = (k: string) => (typeof p[k] === "string" ? (p[k] as string).trim() : "");
  return {
    q: g("q"), kind: g("kind"), status: g("status"), pay: g("pay"), branch: g("branch"),
    from: g("from"), to: g("to"), etaFrom: g("eta_from"), etaTo: g("eta_to"),
    sort: g("sort") || "received_desc", page: Math.max(1, Number(g("page")) || 1),
  };
}

export const SORTS: Record<string, { label: string; col: string; asc: boolean }> = {
  received_desc: { label: "Newest first", col: "received_at", asc: false },
  received_asc: { label: "Oldest first", col: "received_at", asc: true },
  eta_asc: { label: "ETA (soonest)", col: "eta", asc: true },
  balance_desc: { label: "Balance (highest)", col: "balance_usd", asc: false },
  customer_asc: { label: "Customer A–Z", col: "customer_name", asc: true },
};

/** Apply filters to a v_shipments query (used by the page and the CSV export). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyFilters<T>(query: T, f: ShipmentFilters): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = query;
  if (f.q) {
    const s = safeQ(f.q);
    const digits = phoneSearchDigits(s);
    q = q.or(
      [
        `shipment_no.ilike.%${s}%`, `customer_name.ilike.%${s}%`, `container_nos.ilike.%${s}%`,
        `bl_nos.ilike.%${s}%`, `booking_no.ilike.%${s}%`, `vessel.ilike.%${s}%`, `goods.ilike.%${s}%`,
        digits.length >= 4 ? `customer_phone.ilike.%${digits}%` : null,
      ].filter(Boolean).join(","),
    );
  }
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.status === "open") q = q.not("status", "in", "(delivered,empty_returned)");
  else if (f.status) q = q.eq("status", f.status);
  if (f.pay === "owing") q = q.in("payment_status", ["unpaid", "partial"]);
  else if (f.pay) q = q.eq("payment_status", f.pay);
  if (f.branch) q = q.eq("branch_id", f.branch);
  if (f.from) q = q.gte("received_at", f.from);
  if (f.to) q = q.lt("received_at", new Date(new Date(f.to).getTime() + 864e5).toISOString());
  if (f.etaFrom) q = q.gte("eta", f.etaFrom);
  if (f.etaTo) q = q.lte("eta", f.etaTo);
  return q as T;
}

export function shipmentsQuery(supabase: SupabaseClient, f: ShipmentFilters, columns = "*", count = false) {
  const sort = SORTS[f.sort] ?? SORTS.received_desc;
  const base = supabase.from("v_shipments").select(columns, count ? { count: "exact" } : undefined);
  return applyFilters(base, f).order(sort.col, { ascending: sort.asc, nullsFirst: false });
}

export function filtersToSearch(f: ShipmentFilters, override: Partial<ShipmentFilters> = {}) {
  const m = { ...f, ...override };
  const sp = new URLSearchParams();
  const put = (k: string, v: string | number) => { if (v !== "" && v !== undefined && v !== null) sp.set(k, String(v)); };
  put("q", m.q); put("kind", m.kind); put("status", m.status); put("pay", m.pay); put("branch", m.branch);
  put("from", m.from); put("to", m.to); put("eta_from", m.etaFrom); put("eta_to", m.etaTo);
  if (m.sort !== "received_desc") put("sort", m.sort);
  if (m.page > 1) put("page", m.page);
  return sp.toString();
}
