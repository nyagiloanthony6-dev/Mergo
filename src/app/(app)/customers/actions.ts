"use server";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { done, fail, numOrNull, optStr, str } from "@/lib/flash";

export async function addSpecialRate(fd: FormData) {
  const me = await requireProfile();
  const customerId = str(fd, "customer_id");
  const back = `/customers/${customerId}`;
  if (!["admin", "finance"].includes(me.role)) fail(back, "Only admin or finance can set special rates");
  const row = {
    customer_id: customerId,
    category_id: str(fd, "category_id"),
    branch_id: optStr(fd, "branch_id"),
    default_basis: optStr(fd, "default_basis"),
    rate_cbm: numOrNull(fd, "rate_cbm"),
    rate_kg: numOrNull(fd, "rate_kg"),
    rate_pcs: numOrNull(fd, "rate_pcs"),
    min_charge: numOrNull(fd, "min_charge"),
    valid_from: str(fd, "valid_from") || undefined,
    valid_to: optStr(fd, "valid_to"),
    notes: optStr(fd, "notes"),
  };
  if ([row.rate_cbm, row.rate_kg, row.rate_pcs, row.min_charge].every((v) => v === null)) fail(back, "Enter at least one special rate or minimum charge");
  const supabase = await createClient();
  const { error } = await supabase.from("customer_rates").insert(row);
  if (error) fail(back, error);
  done(back, "Special rate saved — it applies to goods received from now on");
}

export async function endSpecialRate(fd: FormData) {
  const me = await requireProfile();
  const back = `/customers/${str(fd, "customer_id")}`;
  if (!["admin", "finance"].includes(me.role)) fail(back, "Only admin or finance can change special rates");
  const supabase = await createClient();
  const { error } = await supabase.from("customer_rates").update({ active: false }).eq("id", str(fd, "id"));
  if (error) fail(back, error);
  done(back, "Special rate stopped");
}
