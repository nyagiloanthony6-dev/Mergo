/** Mergo mark in the Serengeti Labs style: indigo tile, white letter, saffron slash. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#2D2F8F" />
      <text x="31" y="45" textAnchor="middle" fontFamily="Geist, Outfit, Arial, sans-serif" fontWeight="800" fontSize="36" letterSpacing="-2" fill="#FFFFFF">
        m<tspan fill="#F2A007" fontWeight="500">/</tspan>
      </text>
    </svg>
  );
}

export function Logo({ dark = false, byline = true }: { dark?: boolean; byline?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={34} />
      <div className="leading-tight">
        <div className={`font-wordmark text-xl font-extrabold tracking-tight ${dark ? "text-white" : "text-ink"}`}>mergo</div>
        {byline && (
          <div className={`font-wordmark text-[11px] font-medium ${dark ? "text-slate-400" : "text-slate-500"}`}>
            by serengeti<span className="text-saffron">/</span>labs
          </div>
        )}
      </div>
    </div>
  );
}
