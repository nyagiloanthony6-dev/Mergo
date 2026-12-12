type BranchInfo = {
  name: string; country: string; city: string | null; address: string | null; contact_person: string | null;
  phone: string | null; phone2: string | null; whatsapp: string | null; email: string | null; opening_hours: string | null;
};
export const BRANCH_COLS = "name, country, city, address, contact_person, phone, phone2, whatsapp, email, opening_hours";

/** Address + contacts of a branch / warehouse on printed documents. */
export function BranchBlock({ title, branch, highlight }: { title: React.ReactNode; branch: BranchInfo | null | undefined; highlight?: boolean }) {
  if (!branch) return null;
  const phones = [branch.phone, branch.phone2].filter(Boolean).join(" / ");
  return (
    <div className={`rounded-md p-3 text-xs ${highlight ? "border-2 border-ink" : "border border-slate-300"}`}>
      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      <div className="text-sm font-semibold">{branch.name}</div>
      {branch.address && <div className="whitespace-pre-line">{branch.address}</div>}
      <div>{[branch.city, branch.country].filter(Boolean).join(", ")}</div>
      {branch.contact_person && <div>Contact: {branch.contact_person}</div>}
      {phones && <div>Tel: {phones}</div>}
      {branch.whatsapp && <div>WhatsApp: {branch.whatsapp}</div>}
      {branch.email && <div>{branch.email}</div>}
      {branch.opening_hours && <div>Hours: {branch.opening_hours}</div>}
    </div>
  );
}
export const BRANCH_COLS_LANG = "name, country, city, address, contact_person, phone, phone2, whatsapp, email, opening_hours, receipt_language";
