// Phone numbers are stored as full international digits without "+", e.g. 255754000111.

export const COUNTRIES: { iso: string; name: string; dial: string }[] = [
  { iso: "TZ", name: "Tanzania", dial: "255" },
  { iso: "KE", name: "Kenya", dial: "254" },
  { iso: "UG", name: "Uganda", dial: "256" },
  { iso: "RW", name: "Rwanda", dial: "250" },
  { iso: "BI", name: "Burundi", dial: "257" },
  { iso: "CD", name: "DR Congo", dial: "243" },
  { iso: "ZM", name: "Zambia", dial: "260" },
  { iso: "MW", name: "Malawi", dial: "265" },
  { iso: "MZ", name: "Mozambique", dial: "258" },
  { iso: "SS", name: "South Sudan", dial: "211" },
  { iso: "ET", name: "Ethiopia", dial: "251" },
  { iso: "SO", name: "Somalia", dial: "252" },
  { iso: "KM", name: "Comoros", dial: "269" },
  { iso: "ZW", name: "Zimbabwe", dial: "263" },
  { iso: "ZA", name: "South Africa", dial: "27" },
  { iso: "CN", name: "China", dial: "86" },
  { iso: "IN", name: "India", dial: "91" },
  { iso: "AE", name: "UAE", dial: "971" },
  { iso: "OM", name: "Oman", dial: "968" },
  { iso: "TR", name: "Turkey", dial: "90" },
  { iso: "PK", name: "Pakistan", dial: "92" },
  { iso: "GB", name: "United Kingdom", dial: "44" },
  { iso: "US", name: "USA / Canada", dial: "1" },
];

const BY_LENGTH = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);

/**
 * Normalise what staff typed into international digits.
 * "+254 712 345 678" / "00254712345678" → 254712345678 (country code typed wins)
 * "0712 345 678" with dial 254          → 254712345678
 * "254712345678" with dial 254          → 254712345678
 */
export function normalizePhone(raw: string, dial = "255") {
  const t = raw.trim();
  let d = t.replace(/\D/g, "");
  if (t.startsWith("+")) return d;
  if (t.startsWith("00")) return d.slice(2);
  if (d.startsWith(dial) && d.length >= dial.length + 8) return d;
  d = d.replace(/^0+/, "");
  return dial + d;
}

export function countryOf(digits: string | null | undefined) {
  if (!digits) return undefined;
  return BY_LENGTH.find((c) => digits.startsWith(c.dial));
}

/** 255754000111 → "+255 754 000 111" */
export function formatPhone(digits: string | null | undefined) {
  if (!digits) return "";
  const c = countryOf(digits);
  const code = c?.dial ?? "";
  const rest = digits.slice(code.length);
  const grouped = rest.replace(/(\d{3})(?=\d{3,})/g, "$1 ").trim();
  return code ? `+${code} ${grouped}` : `+${digits}`;
}

/** Digits to search for in stored phones: drops a leading 0 so "0754" finds 255754… */
export const phoneSearchDigits = (q: string) => q.replace(/\D/g, "").replace(/^0+/, "");
