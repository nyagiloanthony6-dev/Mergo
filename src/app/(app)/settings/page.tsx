import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { flashParams, type SP } from "@/lib/flash";
import { date, dateTime, num, tzs, usd } from "@/lib/format";
import { Card, Empty, Field, Flash, PageHeader } from "@/components/ui";
import { COUNTRIES } from "@/lib/phone";
import { RECEIPT_LANGUAGES } from "@/lib/receipt-i18n";
import { addBranch, addCategory, addFx, addRate, addStaff, toggleBranch, updateBranch, updateCompany, updateStaff } from "./actions";

const ROLES = ["admin", "origin", "documentation", "warehouse", "finance"];

export default async function SettingsPage({ searchParams }: { searchParams: SP }) {
  const me = await requireProfile();
  const { error, ok } = await flashParams(searchParams);
  const supabase = await createClient();
  const isAdmin = me.role === "admin";

  const [{ data: branches }, { data: categories }, { data: rates }, { data: fx }, { data: staff }, { data: types }] =
    await Promise.all([
      supabase.from("branches").select("*").order("code"),
      supabase.from("cargo_categories").select("*").order("name"),
      supabase
        .from("category_rates")
        .select("*, category:cargo_categories(name), branch:branches(code)")
        .order("effective_from", { ascending: false }),
      supabase.from("fx_rates").select("*").order("effective_from", { ascending: false }).limit(10),
      supabase.from("profiles").select("*, branch:branches(code)").order("full_name"),
      supabase.from("container_types").select("*").order("sort"),
    ]);

  // current = latest effective row per category+branch
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set<string>();
  const currentIds = new Set<string>();
  for (const r of rates ?? []) {
    const k = r.category_id + r.branch_id;
    if (r.effective_from <= today && !seen.has(k)) {
      seen.add(k);
      currentIds.add(r.id);
    }
  }

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Settings" subtitle={isAdmin ? "Configuration used across the system" : "Read only — ask an admin to change settings"} />
      <Flash error={error} ok={ok} />

      <Card title={<>Company {me.company.plan && <span className="ml-2 text-xs font-normal text-slate-500">Plan: {me.company.plan}{me.company.paid_until && <> · paid until {date(me.company.paid_until)}</>}</span>}</>}>
        <form action={updateCompany} className="grid gap-4 sm:grid-cols-3">
          <Field label="Company name"><input name="name" defaultValue={me.company.name} className="input" required /></Field>
          <Field label="Heavy cargo threshold (kg per CBM)">
            <input name="heavy_kg_per_cbm" type="number" step="1" min="1" defaultValue={me.company.heavy_kg_per_cbm} className="input" required />
          </Field>
          <Field label="TIN"><input name="tin" defaultValue={me.company.tin ?? ""} className="input" /></Field>
          <Field label="Default phone country">
            <select name="default_dial_code" defaultValue={me.company.default_dial_code ?? "255"} className="input">
              {COUNTRIES.map((c) => <option key={c.iso} value={c.dial}>{c.name} (+{c.dial})</option>)}
            </select>
          </Field>
          <Field label="Phone"><input name="phone" defaultValue={me.company.phone ?? ""} className="input" /></Field>
          <Field label="Email"><input name="email" type="email" defaultValue={me.company.email ?? ""} className="input" /></Field>
          <Field label="Address"><input name="address" defaultValue={me.company.address ?? ""} className="input" /></Field>
          <p className="text-xs text-slate-500 sm:col-span-2">
            Contact details print on receipts, packing lists and release orders. When a CBM-priced item weighs more than the threshold per CBM, it is charged by weight (KG rate) instead.
          </p>
          <div className="flex items-end justify-end">{isAdmin && <button className="btn">Save</button>}</div>
        </form>
      </Card>

      <Card title="Branches & warehouses">
        <div id="branches" className="space-y-3">
          <p className="text-xs text-slate-500">
            <b>Origin</b> branches receive goods and stuff containers (Guangzhou, Yiwu, Dubai, Mumbai…). <b>Destination</b> warehouses are where customers collect (e.g. Dar es Salaam).
            Addresses and contacts print on goods receipts and release notes.
          </p>
          {branches?.map((b) => (
            <details key={b.id} className={`rounded-lg border border-slate-200 ${b.active ? "" : "opacity-60"}`}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="w-14 font-mono font-semibold">{b.code}</span>
                <span className="font-medium">{b.name}</span>
                <span className={`rounded px-1.5 py-0.5 text-xs ${b.kind === "destination" ? "bg-saffron-soft text-amber-900" : "bg-brand-100 text-brand-700"}`}>{b.kind === "destination" ? "Destination / pickup" : "Origin"}</span>
                <span className="text-slate-500">{[b.city, b.country].filter(Boolean).join(", ")}</span>
                <span className="text-xs text-slate-500">{[b.contact_person, b.phone].filter(Boolean).join(" · ")}</span>
                {!b.address && <span className="text-xs text-coral">address missing</span>}
                {!b.active && <span className="text-xs">inactive</span>}
                <span className="ml-auto text-xs text-brand-600">{isAdmin ? "Edit" : "View"}</span>
              </summary>
              <div className="border-t border-slate-100 p-4">
                <form action={updateBranch} className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <input type="hidden" name="id" value={b.id} />
                  <BranchFields b={b} />
                  {isAdmin && <div className="col-span-2 flex justify-end md:col-span-4"><button className="btn">Save branch</button></div>}
                </form>
                {isAdmin && (
                  <form action={toggleBranch} className="mt-2">
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="active" value={String(!b.active)} />
                    <button className="text-xs text-brand-600 hover:underline">{b.active ? "Deactivate branch" : "Activate branch"}</button>
                  </form>
                )}
              </div>
            </details>
          ))}
          {!branches?.length && <Empty>No branches yet — add Guangzhou, Yiwu, Dubai, Mumbai and your Dar es Salaam warehouse</Empty>}
          {isAdmin && (
            <details className="rounded-lg border border-dashed border-slate-300">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-brand-600">+ Add branch / warehouse</summary>
              <form action={addBranch} className="grid grid-cols-2 gap-3 border-t border-slate-100 p-4 md:grid-cols-4">
                <Field label="Code"><input name="code" placeholder="GZ / DAR" className="input font-mono uppercase" required maxLength={6} /></Field>
                <BranchFields />
                <div className="col-span-2 flex justify-end md:col-span-4"><button className="btn">Add branch</button></div>
              </form>
            </details>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Cargo categories">
          <table id="categories" className="table mb-4">
            <thead><tr><th>Category</th><th className="num">Heavy threshold</th></tr></thead>
            <tbody>
              {categories?.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="num">{c.heavy_kg_per_cbm ? `${num(c.heavy_kg_per_cbm, 0)} kg/CBM` : <span className="text-slate-400">company default</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!categories?.length && <Empty>No categories yet — e.g. General goods, Spare parts, Electronics, Textiles</Empty>}
          {isAdmin && (
            <form action={addCategory} className="grid grid-cols-[1fr_140px_auto] items-end gap-2">
              <Field label="Name"><input name="name" className="input" required /></Field>
              <Field label="Heavy kg/CBM (opt.)"><input name="heavy_kg_per_cbm" type="number" min="1" className="input" /></Field>
              <button className="btn">Add</button>
            </form>
          )}
        </Card>
      </div>

      <Card title="Rates per category per branch (USD)">
        <div id="rates" className="overflow-x-auto">
          <table className="table mb-4">
            <thead>
              <tr><th>Category</th><th>Branch</th><th>Charge by</th><th className="num">Per CBM</th><th className="num">Per KG</th><th className="num">Per PC</th><th className="num">Min charge</th><th>Effective</th><th></th></tr>
            </thead>
            <tbody>
              {rates?.map((r) => (
                <tr key={r.id} className={currentIds.has(r.id) ? "" : "text-slate-400"}>
                  <td>{r.category?.name}</td>
                  <td className="font-mono">{r.branch?.code}</td>
                  <td>{r.default_basis}</td>
                  <td className="num">{r.rate_cbm != null ? usd(r.rate_cbm) : "—"}</td>
                  <td className="num">{r.rate_kg != null ? usd(r.rate_kg) : "—"}</td>
                  <td className="num">{r.rate_pcs != null ? usd(r.rate_pcs) : "—"}</td>
                  <td className="num">{usd(r.min_charge)}</td>
                  <td>{date(r.effective_from)}</td>
                  <td>{currentIds.has(r.id) ? <span className="text-xs text-emerald-700">current</span> : r.effective_from > today ? <span className="text-xs">scheduled</span> : <span className="text-xs">old</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rates?.length && <Empty>No rates yet. Receiving is blocked until a category has a rate at the branch.</Empty>}
        </div>
        {isAdmin && (
          <form action={addRate} className="grid grid-cols-2 items-end gap-2 md:grid-cols-9">
            <Field label="Category" className="col-span-2">
              <select name="category_id" className="input" required>{categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </Field>
            <Field label="Branch">
              <select name="branch_id" className="input" required>{branches?.filter((b) => b.active && b.kind !== "destination").map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select>
            </Field>
            <Field label="Charge by">
              <select name="default_basis" className="input"><option>CBM</option><option>KG</option><option>PCS</option></select>
            </Field>
            <Field label="Per CBM"><input name="rate_cbm" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Per KG"><input name="rate_kg" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Per PC"><input name="rate_pcs" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Min charge"><input name="min_charge" type="number" step="0.01" min="0" defaultValue="0" className="input" /></Field>
            <Field label="Effective from"><input name="effective_from" type="date" defaultValue={today} className="input" /></Field>
            <div className="col-span-2 md:col-span-9 flex items-center justify-between gap-4">
              <p className="text-xs text-slate-500">Setting a new rate keeps the old one for receipts already recorded. Fill the KG rate on CBM categories so heavy cargo can switch to weight.</p>
              <button className="btn">Save rate</button>
            </div>
          </form>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Exchange rate (TZS per 1 USD)">
          <div id="fx">
            {fx?.[0] ? (
              <div className="mb-4">
                <div className="text-3xl font-semibold tabular-nums">{tzs(fx[0].rate)}</div>
                <div className="text-xs text-slate-500">set {dateTime(fx[0].effective_from)} — used for TZS payments</div>
              </div>
            ) : (
              <Empty>No rate set — TZS payments are blocked until you add one.</Empty>
            )}
            {isAdmin && (
              <form action={addFx} className="flex items-end gap-2">
                <Field label="New rate" className="flex-1"><input name="rate" type="number" step="0.01" min="1" className="input" required /></Field>
                <button className="btn">Update</button>
              </form>
            )}
            {fx && fx.length > 1 && (
              <ul className="mt-4 space-y-1 text-xs text-slate-500">
                {fx.slice(1).map((f) => <li key={f.id}>{tzs(f.rate)} · {dateTime(f.effective_from)}</li>)}
              </ul>
            )}
          </div>
        </Card>

        <Card title="Container types">
          <table className="table">
            <thead><tr><th>Code</th><th>Type</th><th className="num">Usable CBM</th><th className="num">Max payload</th></tr></thead>
            <tbody>
              {types?.map((t) => (
                <tr key={t.code}><td className="font-mono">{t.code}</td><td>{t.name}</td><td className="num">{num(t.max_cbm)}</td><td className="num">{num(t.max_kg, 0)} kg</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Staff">
        <div id="staff" className="overflow-x-auto">
          <table className="table mb-4">
            <thead><tr><th>Name</th><th>Role</th><th>Home branch</th><th></th></tr></thead>
            <tbody>
              {staff?.map((s) => (
                <tr key={s.id}>
                  <td>{s.full_name}</td>
                  {isAdmin && s.id !== me.id ? (
                    <td colSpan={3}>
                      <form action={updateStaff} className="flex gap-2">
                        <input type="hidden" name="id" value={s.id} />
                        <select name="role" defaultValue={s.role} className="input max-w-40">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                        <select name="branch_id" defaultValue={s.branch_id ?? ""} className="input max-w-40">
                          <option value="">— Dar / none —</option>
                          {branches?.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
                        </select>
                        <button className="btn-secondary">Save</button>
                      </form>
                    </td>
                  ) : (
                    <>
                      <td className="capitalize">{s.role}</td>
                      <td>{s.branch?.code ?? "—"}</td>
                      <td />
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isAdmin && (
          <form action={addStaff} className="grid grid-cols-2 items-end gap-2 md:grid-cols-6">
            <Field label="Full name"><input name="full_name" className="input" required /></Field>
            <Field label="Email"><input name="email" type="email" className="input" required /></Field>
            <Field label="Temp password"><input name="password" minLength={8} className="input" required /></Field>
            <Field label="Role"><select name="role" className="input">{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <Field label="Home branch">
              <select name="branch_id" className="input"><option value="">— Dar / none —</option>{branches?.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select>
            </Field>
            <button className="btn">Add staff</button>
          </form>
        )}
      </Card>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function BranchFields({ b = {} as Record<string, any> }: { b?: Record<string, any> }) {
  return (
    <>
      <Field label="Name"><input name="name" defaultValue={b.name ?? ""} className="input" required placeholder="Guangzhou warehouse" /></Field>
      <Field label="Type">
        <select name="kind" defaultValue={b.kind ?? "origin"} className="input">
          <option value="origin">Origin (receives goods)</option>
          <option value="destination">Destination / pickup warehouse</option>
        </select>
      </Field>
      <Field label="Country"><input name="country" defaultValue={b.country ?? ""} className="input" required placeholder="China" /></Field>
      <Field label="City"><input name="city" defaultValue={b.city ?? ""} className="input" placeholder="Guangzhou" /></Field>
      <Field label="Address" className="col-span-2"><textarea name="address" defaultValue={b.address ?? ""} rows={2} className="input" placeholder="Street, building, area, landmark" /></Field>
      <Field label="Contact person"><input name="contact_person" defaultValue={b.contact_person ?? ""} className="input" /></Field>
      <Field label="Opening hours"><input name="opening_hours" defaultValue={b.opening_hours ?? ""} className="input" placeholder="Mon–Sat 08:00–17:00" /></Field>
      <Field label="Phone"><input name="phone" defaultValue={b.phone ?? ""} className="input" placeholder="+86 138 0000 0000" /></Field>
      <Field label="Phone 2"><input name="phone2" defaultValue={b.phone2 ?? ""} className="input" /></Field>
      <Field label="WhatsApp"><input name="whatsapp" defaultValue={b.whatsapp ?? ""} className="input" /></Field>
      <Field label="Email"><input name="email" type="email" defaultValue={b.email ?? ""} className="input" /></Field>
      <Field label="Receipt 2nd language">
        <select name="receipt_language" defaultValue={b.receipt_language ?? ""} className="input">
          <option value="">English only</option>
          {RECEIPT_LANGUAGES.map((l) => <option key={l.code} value={l.code}>English + {l.name}</option>)}
        </select>
      </Field>
    </>
  );
}
