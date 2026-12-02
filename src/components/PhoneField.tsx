import { COUNTRIES } from "@/lib/phone";

/** Country code + local number. Submits <name> and <name>_cc. */
export function PhoneField({ name, label, defaultDial, required }: { name: string; label: string; defaultDial: string; required?: boolean }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="flex gap-1">
        <select name={`${name}_cc`} defaultValue={defaultDial} className="input w-28 shrink-0 px-2" aria-label="Country code">
          {COUNTRIES.map((c) => <option key={c.iso} value={c.dial}>{c.iso} +{c.dial}</option>)}
        </select>
        <input name={name} className="input" placeholder="0754 000 000" inputMode="tel" required={required} />
      </div>
    </label>
  );
}
