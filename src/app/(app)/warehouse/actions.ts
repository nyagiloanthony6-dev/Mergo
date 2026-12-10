"use server";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { done, fail, optStr, str } from "@/lib/flash";

export async function releaseReceipt(fd: FormData) {
  const me = await requireProfile();
  const supabase = await createClient();
  const receiptId = str(fd, "receipt_id");
  const back = "/warehouse" + (str(fd, "q") ? `?q=${encodeURIComponent(str(fd, "q"))}` : "");
  const { data: r } = await supabase.from("v_receipt_summary").select("stage, balance_usd, release_note_id, customer_name").eq("id", receiptId).single();
  if (!r) fail(back, "Receipt not found");
  if (r.stage !== "offloaded") fail(back, "Goods must be offloaded at the warehouse before release");

  const override = str(fd, "override") === "on" && me.role === "admin";
  let note: { id: string; verify_code: string; status: string; authorized_name: string | null } | null = null;
  if (r.release_note_id) {
    const { data } = await supabase.from("release_notes").select("id, verify_code, status, authorized_name").eq("id", r.release_note_id).single();
    note = data;
  }
  if (note) {
    const code = str(fd, "verify_code").toUpperCase().replace(/\s/g, "");
    if (code !== note.verify_code && !override) fail(back, "Verification code does not match the release note");
  }
  if (Number(r.balance_usd) > 0.009 && !override) fail(back, "Customer has an unpaid balance — record payment first");

  const method = str(fd, "delivery_method") as "collect" | "delivery";
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("release_orders")
    .insert({
      receipt_id: receiptId,
      release_note_id: note?.id ?? null,
      delivery_method: method,
      delivery_address: method === "delivery" ? optStr(fd, "delivery_address") : null,
      collected_by: optStr(fd, "collected_by") ?? note?.authorized_name ?? r.customer_name,
      notes: override ? "Released with admin override" : note ? "Release note verified" : null,
      delivered_at: method === "collect" ? now : null,
    })
    .select("id")
    .single();
  if (error) fail(back, error);
  if (note) await supabase.from("release_notes").update({ status: "used", used_at: now }).eq("id", note.id);
  redirect(`/print/release/${data.id}`);
}

export async function markDelivered(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const { error } = await supabase.from("release_orders").update({ delivered_at: new Date().toISOString() }).eq("id", str(fd, "id"));
  if (error) fail("/warehouse", error);
  done("/warehouse", "Marked as delivered");
}
