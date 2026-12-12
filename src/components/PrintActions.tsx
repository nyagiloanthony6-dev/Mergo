"use client";
import { useEffect } from "react";

/** Toolbar above a printed document (hidden when printing). Optionally opens the print dialog on load. */
export function PrintActions({
  autoPrint, whatsapp, links = [], banner,
}: {
  autoPrint?: boolean;
  whatsapp?: { phone: string; text: string } | null;
  links?: { href: string; label: string; primary?: boolean }[];
  banner?: string;
}) {
  useEffect(() => {
    if (!autoPrint) return;
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, [autoPrint]);

  return (
    <div className="no-print mx-auto mb-6 max-w-2xl space-y-2">
      {banner && <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{banner}</div>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => window.print()} className="btn">Print / save PDF</button>
        {whatsapp && (
          <a target="_blank" rel="noreferrer" className="btn-secondary" href={`https://wa.me/${whatsapp.phone}?text=${encodeURIComponent(whatsapp.text)}`}>
            Send on WhatsApp
          </a>
        )}
        {links.map((l) => (
          <a key={l.href} href={l.href} className={l.primary ? "btn" : "btn-secondary"}>{l.label}</a>
        ))}
      </div>
    </div>
  );
}
