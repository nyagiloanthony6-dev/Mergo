"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { done, fail, numOrNull, optStr, str } from "@/lib/flash";
import { BL_STAGES, padReadiness, stageIndex, type BlStage } from "@/lib/export";

const page = (id: string) => `/bls/${id}`;
const nowIso = () => new Date().toISOString();
/** "2026-12-10T14:30" (datetime-local) → ISO, or null */
const dt = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v ? new Date(v).toISOString() : null;
};

const blFields = (fd: FormData) => ({
  bl_no: str(fd, "bl_no").toUpperCase(),
  shipping_line: optStr(fd, "shipping_line"),
  vessel: optStr(fd, "vessel"),
  voyage: optStr(fd, "voyage"),
  port_of_loading: optStr(fd, "port_of_loading"),
  port_of_discharge: str(fd, "port_of_discharge") || "Dar es Salaam",
  etd: optStr(fd, "etd"),
  eta: optStr(fd, "eta"),
  notes: optStr(fd, "notes"),
});

const bookingFields = (fd: FormData) => ({
  ...blFields(fd),
  booking_no: optStr(fd, "booking_no"),
  booking_date: optStr(fd, "booking_date"),
  freight_terms: str(fd, "freight_terms") || "prepaid",
  containers_booked: optStr(fd, "containers_booked"),
  si_cutoff: dt(fd, "si_cutoff"),
  cy_cutoff: dt(fd, "cy_cutoff"),
  release_type: str(fd, "release_type") || "telex",
});

export async function createBl(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("bills_of_lading").insert(bookingFields(fd)).select("id").single();
  if (error) fail("/bls", error.code === "23505" ? "That BL number already exists" : error);
  redirect(`/bls/${data.id}?ok=` + encodeURIComponent("Shipment created — add the booking details and containers"));
}

export async function updateBooking(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "id");
  const { error } = await supabase.from("bills_of_lading").update(bookingFields(fd)).eq("id", id);
  if (error) fail(page(id), error.code === "23505" ? "That BL number already exists" : error);
  done(page(id), "Booking saved");
}

// ---------------------------------------------------------------- containers
export async function assignContainers(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "bl_id");
  const ids = fd.getAll("container_id").map(String);
  if (!ids.length) fail(page(id), "Select containers to assign");
  const { data: bl } = await supabase.from("bills_of_lading").select("stage").eq("id", id).single();
  if (bl && stageIndex(bl.stage) >= stageIndex("on_board")) fail(page(id), "Vessel already loaded — containers can no longer be added to this BL");
  const { error } = await supabase.from("containers").update({ bl_id: id }).in("id", ids);
  if (error) fail(page(id), error);
  done(page(id), `${ids.length} container(s) added to the BL`);
}

export async function removeContainer(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "bl_id");
  const { data: c } = await supabase.from("containers").select("status, loaded_on_vessel_at").eq("id", str(fd, "container_id")).single();
  if (c && (!["stuffing", "stuffed"].includes(c.status) || c.loaded_on_vessel_at)) fail(page(id), "Container is already on the vessel; it cannot be removed from the BL");
  const { error } = await supabase.from("containers").update({ bl_id: null }).eq("id", str(fd, "container_id"));
  if (error) fail(page(id), error);
  revalidatePath(page(id));
  redirect(page(id));
}

/** Per-container port milestones: gate-in, loaded on vessel, VGM. */
export async function updateContainerPort(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "bl_id");
  const { error } = await supabase
    .from("containers")
    .update({ gate_in_at: dt(fd, "gate_in_at"), loaded_on_vessel_at: dt(fd, "loaded_on_vessel_at"), vgm_kg: numOrNull(fd, "vgm_kg") })
    .eq("id", str(fd, "container_id"));
  if (error) fail(page(id), error);
  done(page(id), "Container updated");
}

// ---------------------------------------------------------------- stages
/** Move the BL one stage forward or back, keeping its containers in step. */
export async function setBlStage(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "id");
  const back = str(fd, "back") || page(id);
  const direction = str(fd, "direction");
  const target = str(fd, "stage") as BlStage;

  const { data: bl } = await supabase.from("v_bl_summary").select("*").eq("id", id).single();
  if (!bl) fail(back, "BL not found");
  const cur = stageIndex(bl.stage);
  const next = stageIndex(target);
  if (next < 0 || (direction === "forward" ? next !== cur + 1 : next !== cur - 1)) fail(back, "Invalid stage change");

  const { data: containers } = await supabase.from("containers").select("id, container_no, status, seal_no, gate_in_at, loaded_on_vessel_at").eq("bl_id", id);
  const cs = containers ?? [];
  const patch: Record<string, unknown> = { stage: target };
  const now = nowIso();

  if (direction === "forward") {
    switch (target) {
      case "booked":
        if (!bl.booking_no) fail(back, "Enter the shipping line booking number first");
        if (!bl.shipping_line) fail(back, "Enter the shipping line first");
        patch.booked_at = now;
        break;
      case "gated_in": {
        if (!cs.length) fail(back, "Add containers to the BL first");
        const open = cs.filter((c) => c.status === "stuffing" || !c.seal_no);
        if (open.length) fail(back, `Seal these containers first (mark as stuffed with seal number): ${open.map((c) => c.container_no).join(", ")}`);
        patch.gated_in_at = now;
        const ids = cs.filter((c) => !c.gate_in_at).map((c) => c.id);
        if (ids.length) await supabase.from("containers").update({ gate_in_at: now }).in("id", ids);
        break;
      }
      case "on_board": {
        patch.on_board_date = str(fd, "on_board_date") || now.slice(0, 10);
        const ids = cs.filter((c) => !c.loaded_on_vessel_at).map((c) => c.id);
        if (ids.length) await supabase.from("containers").update({ loaded_on_vessel_at: new Date(patch.on_board_date as string).toISOString() }).in("id", ids);
        break;
      }
      case "sailed": {
        const sailed = dt(fd, "sailed_at") ?? now;
        patch.sailed_at = sailed;
        const ids = cs.filter((c) => c.status === "stuffed").map((c) => c.id);
        if (ids.length) {
          const { error } = await supabase.from("containers").update({ status: "in_transit", departed_at: sailed }).in("id", ids);
          if (error) fail(back, error);
        }
        break;
      }
      case "arrived": {
        const arrived = dt(fd, "arrived_at") ?? now;
        patch.arrived_at = arrived;
        const ids = cs.filter((c) => c.status === "in_transit").map((c) => c.id);
        if (ids.length) {
          const { error } = await supabase.from("containers").update({ status: "arrived", arrived_at: arrived }).in("id", ids);
          if (error) fail(back, error);
        }
        break;
      }
    }
  } else {
    // undo the step we are leaving
    const leaving = BL_STAGES[cur];
    if (leaving === "sailed") {
      if (cs.some((c) => !["in_transit", "stuffed"].includes(c.status))) fail(back, "Containers have already progressed past transit; undo is not possible");
      await supabase.from("containers").update({ status: "stuffed", departed_at: null }).eq("bl_id", id).eq("status", "in_transit");
      patch.sailed_at = null;
    }
    if (leaving === "arrived") {
      if (cs.some((c) => !["arrived", "in_transit"].includes(c.status))) fail(back, "Containers are already in customs or beyond; undo is not possible");
      await supabase.from("containers").update({ status: "in_transit", arrived_at: null }).eq("bl_id", id).eq("status", "arrived");
      patch.arrived_at = null;
    }
    if (leaving === "on_board") patch.on_board_date = null;
    if (leaving === "gated_in") patch.gated_in_at = null;
    if (leaving === "booked") patch.booked_at = null;
  }

  const { error } = await supabase.from("bills_of_lading").update(patch).eq("id", id);
  if (error) fail(back, error);
  revalidatePath("/bls");
  revalidatePath("/prearrival");
  redirect(back);
}

// ---------------------------------------------------------------- export charges
export async function addCharge(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "bl_id");
  const currency = str(fd, "currency") || "USD";
  const { error } = await supabase.from("export_charges").insert({
    bl_id: id,
    container_id: optStr(fd, "container_id"),
    charge_type: str(fd, "charge_type") || "Other",
    vendor: optStr(fd, "vendor"),
    invoice_no: optStr(fd, "invoice_no"),
    currency,
    amount: Number(str(fd, "amount")),
    fx_rate: currency === "USD" ? null : numOrNull(fd, "fx_rate"),
    paid: str(fd, "paid") === "on",
    notes: optStr(fd, "notes"),
  });
  if (error) fail(page(id) + "#charges", error);
  redirect(page(id) + "#charges");
}

export async function toggleChargePaid(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "bl_id");
  const { error } = await supabase.from("export_charges").update({ paid: str(fd, "paid") === "true" }).eq("id", str(fd, "charge_id"));
  if (error) fail(page(id), error);
  redirect(page(id) + "#charges");
}

export async function deleteCharge(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "bl_id");
  const { error } = await supabase.from("export_charges").delete().eq("id", str(fd, "charge_id"));
  if (error) fail(page(id), error);
  redirect(page(id) + "#charges");
}

// ---------------------------------------------------------------- BL release
export async function updateRelease(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "id");
  const { error } = await supabase
    .from("bills_of_lading")
    .update({
      release_type: str(fd, "release_type") || "telex",
      telex_released_at: dt(fd, "telex_released_at"),
      obl_courier: optStr(fd, "obl_courier"),
      obl_tracking: optStr(fd, "obl_tracking"),
      obl_dispatched_at: optStr(fd, "obl_dispatched_at"),
      obl_received_at: optStr(fd, "obl_received_at"),
    })
    .eq("id", id);
  if (error) fail(page(id) + "#release", error);
  done(page(id), "BL release updated");
}

// ---------------------------------------------------------------- hand-over to Dar
export async function sendToDar(fd: FormData) {
  const me = await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "id");
  const { data: bl } = await supabase.from("v_bl_summary").select("*").eq("id", id).single();
  if (!bl) fail(page(id), "BL not found");
  const r = padReadiness(bl);
  const override = str(fd, "override") === "on" && me.role === "admin";
  if (!r.ready && !override) fail(page(id), "Not ready for pre-arrival declaration. Missing: " + r.missing.join(", "));
  const { error } = await supabase
    .from("bills_of_lading")
    .update({ pad_status: "sent_to_dar", docs_sent_at: nowIso(), docs_sent_by: me.id })
    .eq("id", id);
  if (error) fail(page(id), error);
  revalidatePath("/prearrival");
  done(page(id), "Documents handed over to the Dar team for pre-arrival declaration");
}

export async function recordPad(fd: FormData) {
  await requireProfile();
  const supabase = await createClient();
  const id = str(fd, "id");
  const back = str(fd, "back") || page(id);
  const reference = optStr(fd, "pad_reference");
  const { error } = await supabase
    .from("bills_of_lading")
    .update({
      pad_reference: reference,
      pad_lodged_at: reference ? dt(fd, "pad_lodged_at") ?? nowIso() : null,
      pad_status: reference ? "lodged" : "sent_to_dar",
    })
    .eq("id", id);
  if (error) fail(back, error);
  revalidatePath("/prearrival");
  done(back, reference ? "Pre-arrival declaration recorded" : "PAD reference cleared");
}
