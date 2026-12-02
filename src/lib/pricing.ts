// Client-side preview of the pricing rule. The database trigger (trg_price_item)
// is the source of truth; keep the two in sync.
export type Basis = "CBM" | "KG" | "PCS";

export type Rate = {
  id: string;
  category_id: string;
  branch_id: string;
  default_basis: Basis;
  rate_cbm: number | null;
  rate_kg: number | null;
  rate_pcs: number | null;
  min_charge: number;
  effective_from: string;
};

export function priceItem(
  item: { cbm: number; weight_kg: number; pieces: number },
  rate: Rate | undefined,
  heavyKgPerCbm: number,
) {
  if (!rate) return null;
  let basis: Basis = rate.default_basis;
  if (basis === "CBM" && item.cbm > 0 && rate.rate_kg != null && item.weight_kg / item.cbm > heavyKgPerCbm) {
    basis = "KG";
  }
  const qty = basis === "CBM" ? item.cbm : basis === "KG" ? item.weight_kg : item.pieces;
  const unit = Number((basis === "CBM" ? rate.rate_cbm : basis === "KG" ? rate.rate_kg : rate.rate_pcs) ?? 0);
  const charge = Math.max(Math.round(qty * unit * 100) / 100, Number(rate.min_charge));
  return { basis, qty, unit, charge, heavy: basis !== rate.default_basis };
}

/** Latest rate effective on or before `onDate` for category + branch. */
export function pickRate(rates: Rate[], categoryId: string, branchId: string, onDate = new Date()) {
  const day = onDate.toISOString().slice(0, 10);
  return rates
    .filter((r) => r.category_id === categoryId && r.branch_id === branchId && r.effective_from <= day)
    .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))[0];
}

export type SpecialRate = {
  id: string;
  customer_id: string;
  category_id: string;
  branch_id: string | null;
  default_basis: Basis | null;
  rate_cbm: number | null;
  rate_kg: number | null;
  rate_pcs: number | null;
  min_charge: number | null;
  valid_from: string;
  valid_to: string | null;
  active: boolean;
};

/** Best special rate for customer + category + branch on a date (branch-specific beats all-branches). */
export function pickSpecial(specials: SpecialRate[], categoryId: string, branchId: string, onDate = new Date()) {
  const day = onDate.toISOString().slice(0, 10);
  return specials
    .filter((s) => s.active && s.category_id === categoryId && (s.branch_id === branchId || s.branch_id === null) &&
      s.valid_from <= day && (!s.valid_to || s.valid_to >= day))
    .sort((a, b) => (a.branch_id === null ? 1 : 0) - (b.branch_id === null ? 1 : 0) || (a.valid_from < b.valid_from ? 1 : -1))[0];
}

/** Mirrors trg_price_item: special rate fields override the standard rate where set. */
export function priceWithSpecial(
  item: { cbm: number; weight_kg: number; pieces: number },
  std: Rate | undefined,
  special: SpecialRate | undefined,
  heavyKgPerCbm: number,
) {
  const standard = priceItem(item, std, heavyKgPerCbm);
  if (!special) return standard ? { ...standard, standardCharge: standard.charge, standardUnit: standard.unit, discount: 0, special: false } : null;
  const basis = (special.default_basis ?? std?.default_basis) as Basis | undefined;
  if (!basis) return null;
  const merged: Rate = {
    id: special.id, category_id: special.category_id, branch_id: special.branch_id ?? "", effective_from: special.valid_from,
    default_basis: basis,
    rate_cbm: special.rate_cbm ?? std?.rate_cbm ?? null,
    rate_kg: special.rate_kg ?? std?.rate_kg ?? null,
    rate_pcs: special.rate_pcs ?? std?.rate_pcs ?? null,
    min_charge: Number(special.min_charge ?? std?.min_charge ?? 0),
  };
  const eff = priceItem(item, merged, heavyKgPerCbm);
  if (!eff) return null;
  return {
    ...eff,
    standardCharge: standard?.charge ?? null,
    standardUnit: standard?.unit ?? null,
    discount: standard ? Math.round((standard.charge - eff.charge) * 100) / 100 : 0,
    special: true,
  };
}
