"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/shipments", label: "Shipments" },
  { href: "/receiving", label: "LCL receiving" },
  { href: "/containers", label: "Containers" },
  { href: "/bls", label: "Export shipments" },
  { href: "/prearrival", label: "Pre-arrival (Dar)" },
  { href: "/warehouse", label: "Dar warehouse" },
  { href: "/payments", label: "Payments" },
  { href: "/customers", label: "Customers" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`whitespace-nowrap rounded-md border-l-2 px-3 py-2 text-sm ${active ? "border-saffron bg-brand-600 font-medium text-white" : "border-transparent text-slate-300 hover:bg-white/5 hover:text-white"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
