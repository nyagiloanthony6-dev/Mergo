"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/format";
import { normalizePhone } from "@/lib/phone";
import { fail, str } from "@/lib/flash";

export async function findCustomerByPhone(phone: string, dial: string) {
  await requireProfile();
  const supabase = await createClient();
  const { data } = await supabase.from("customers").select("id, name, phone").eq("phone", normalizePhone(phone, dial)).maybeSingle();
  if (!data) return null;
  const { data: specials } = await supabase.from("customer_rates").select("*").eq("customer_id", data.id).eq("active", true);
  return { ...data, specials: (specials ?? []) as import("@/lib/pricing").SpecialRate[] };
}

/** Find or create a customer by phone; updates the name if it changed. */
export async function upsertCustomer(name: string, phoneRaw: string, dial: string) {
  const supabase = await createClient();
  const phone = normalizePhone(phoneRaw, dial);
  if (phone.length - dial.length < 6 || phone.length > 15) throw new Error("Enter a valid phone number");
  const { data: existing } = await supabase.from("customers").select("id, name").eq("phone", phone).maybeSingle();
  if (existing) {
    if (name && existing.name !== name) await supabase.from("customers").update({ name }).eq("id", existing.id);
    return existing.id as string;
  }
  if (!name) throw new Error("Customer name is required for a new customer");
  const { data, error } = await supabase.from("customers").insert({ name, phone }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

export type ReceiptItemInput = {
  item_name: string;
  hs_code?: string;
  category_id: string;
  cbm: number;
  weight_kg: number;
  pieces: number;
  packages: number;
};

export async function createReceipt(input: {
  branch_id: string;
  customer_name: string;
  customer_phone: string;
  customer_dial: string;
  notes?: string;
  items: ReceiptItemInput[];
}): Promise<{ error: string } | void> {
  await requireProfile();
  const supabase = await createClient();
  let receiptId: string;
  try {
    if (!input.items.length) throw new Error("Add at least one item");
    for (const it of input.items) {
      if (!it.item_name || !it.category_id) throw new Error("Every item needs a name and category");
      if (it.cbm <= 0 && it.weight_kg <= 0 && it.pieces <= 0) throw new Error(`Enter CBM, weight or pieces for "${it.item_name}"`);
    }
    const customer_id = await upsertCustomer(input.customer_name.trim(), input.customer_phone, input.customer_dial);
    const { data: receipt, error } = await supabase
      .from("lcl_receipts")
      .insert({ branch_id: input.branch_id, customer_id, notes: input.notes || null })
      .select("id")
      .single();
    if (error) throw error;
    receiptId = receipt.id;
    const { error: e2 } = await supabase
      .from("lcl_receipt_items")
      .insert(input.items.map((it) => ({ ...it, hs_code: it.hs_code || null, receipt_id: receipt.id })));
    if (e2) {
      await supabase.from("lcl_receipts").delete().eq("id", receipt.id);
      throw e2;
    }
  } catch (e) {
    return { error: errMsg(e) };
  }
  revalidatePath("/receiving");
  redirect(`/receiving/${receiptId}?ok=` + encodeURIComponent("Goods received"));
}

export async function addItem(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const receipt_id = str(fd, "receipt_id");
  const back = `/receiving/${receipt_id}`;
  const { error } = await supabase.from("lcl_receipt_items").insert({
    receipt_id,
    item_name: str(fd, "item_name"),
    hs_code: str(fd, "hs_code") || null,
    category_id: str(fd, "category_id"),
    cbm: Number(str(fd, "cbm") || 0),
    weight_kg: Number(str(fd, "weight_kg") || 0),
    pieces: Number(str(fd, "pieces") || 0),
    packages: Number(str(fd, "packages") || 0),
  });
  if (error) fail(back, error);
  revalidatePath(back);
  redirect(back);
}

/** Re-price all items of a receipt with today's rules (e.g. special rate agreed after receiving). */
export async function repriceReceipt(fd: FormData) {
  const me = await requireProfile();
  const id = str(fd, "receipt_id");
  const back = `/receiving/${id}`;
  if (!["admin", "finance"].includes(me.role)) fail(back, "Only admin or finance can re-apply rates");
  const supabase = await createClient();
  const { data: r } = await supabase.from("v_receipt_summary").select("release_no").eq("id", id).single();
  if (r?.release_no) fail(back, "Goods already released — rates can no longer change");
  const { error } = await supabase.from("lcl_receipt_items").update({ rate_id: null }).eq("receipt_id", id);
  if (error) fail(back, error);
  redirect(back + "?ok=" + encodeURIComponent("Rates re-applied"));
}

export async function deleteItem(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const back = `/receiving/${str(fd, "receipt_id")}`;
  const { data: item } = await supabase.from("lcl_receipt_items").select("container_id").eq("id", str(fd, "id")).single();
  if (item?.container_id) fail(back, "Item is loaded in a container — remove it from the container first");
  const { error } = await supabase.from("lcl_receipt_items").delete().eq("id", str(fd, "id"));
  if (error) fail(back, error);
  revalidatePath(back);
  redirect(back);
}

// ---------------------------------------------------------------- release notes
export async function issueReleaseNote(fd: FormData) {
  const me = await requireProfile();
  const supabase = await createClient();
  const receiptId = str(fd, "receipt_id");
  const back = `/receiving/${receiptId}`;
  const { data: r } = await supabase.from("v_receipt_summary").select("balance_usd, release_no").eq("id", receiptId).single();
  if (!r) fail(back, "Receipt not found");
  if (r.release_no) fail(back, "Goods are already released");
  if (Number(r.balance_usd) > 0.009 && !(me.role === "admin" && str(fd, "override") === "on")) {
    fail(back, `Not fully paid — balance ${Number(r.balance_usd).toFixed(2)} USD. Record the payment first.`);
  }
  const { data, error } = await supabase
    .from("release_notes")
    .insert({
      receipt_id: receiptId,
      authorized_name: str(fd, "authorized_name") || null,
      authorized_id: str(fd, "authorized_id") || null,
      authorized_phone: str(fd, "authorized_phone") || null,
      pickup_branch_id: str(fd, "pickup_branch_id") || null,
      notes: str(fd, "notes") || null,
    })
    .select("id, note_no")
    .single();
  if (error) fail(back, error.code === "23505" ? "A release note is already active for this shipment" : error);
  redirect(`${back}?ok=` + encodeURIComponent(`Release note ${data.note_no} issued — print it or send it to the customer`));
}

export async function cancelReleaseNote(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const back = `/receiving/${str(fd, "receipt_id")}`;
  const reason = str(fd, "reason");
  if (!reason) fail(back, "Give a reason for cancelling the release note");
  const { error } = await supabase
    .from("release_notes")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: reason })
    .eq("id", str(fd, "id"))
    .eq("status", "issued");
  if (error) fail(back, error);
  redirect(`${back}?ok=` + encodeURIComponent("Release note cancelled — a new one can be issued"));
}
