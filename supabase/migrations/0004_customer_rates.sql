-- =====================================================================
-- Customer special rates (negotiated / contract rates)
-- e.g. standard General goods GZ = $500/CBM, customer X agreed $400/CBM
-- =====================================================================

create or replace function has_role(p_roles staff_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = any (p_roles) from profiles where id = auth.uid()), false)
$$;

create table customer_rates (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null default current_company_id() references companies (id) on delete cascade,
  customer_id    uuid not null references customers (id) on delete cascade,
  category_id    uuid not null references cargo_categories (id) on delete cascade,
  branch_id      uuid references branches (id) on delete cascade,   -- null = all branches
  default_basis  charge_basis,                                       -- null = same as standard
  rate_cbm       numeric(12,2) check (rate_cbm >= 0),                -- null = standard rate
  rate_kg        numeric(12,2) check (rate_kg  >= 0),
  rate_pcs       numeric(12,2) check (rate_pcs >= 0),
  min_charge     numeric(12,2) check (min_charge >= 0),
  valid_from     date not null default current_date,
  valid_to       date,                                               -- null = open-ended
  active         boolean not null default true,
  notes          text,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from),
  check (num_nonnulls(rate_cbm, rate_kg, rate_pcs, min_charge) > 0)
);
create index on customer_rates (customer_id, category_id, valid_from desc);

alter table customer_rates enable row level security;
create policy customer_rates_read on customer_rates for select to authenticated
  using (company_id = current_company_id());
create policy customer_rates_write on customer_rates for all to authenticated
  using (company_id = current_company_id() and has_role(array['admin', 'finance']::staff_role[]))
  with check (company_id = current_company_id() and has_role(array['admin', 'finance']::staff_role[]));

-- Pricing snapshot: what the standard price would have been, and the discount given
alter table lcl_receipt_items
  add column special_rate_id     uuid references customer_rates (id) on delete set null,
  add column standard_rate_usd   numeric(12,2),
  add column standard_charge_usd numeric(12,2),
  add column discount_usd        numeric(12,2) not null default 0;   -- standard − charged (negative = surcharge)

-- Core pricing calculation, shared by standard and special pricing
create or replace function calc_charge(
  p_basis charge_basis, p_cbm numeric, p_kg numeric, p_pcs numeric,
  p_rate_cbm numeric, p_rate_kg numeric, p_rate_pcs numeric, p_min numeric, p_heavy numeric,
  out basis charge_basis, out qty numeric, out unit numeric, out charge numeric)
language plpgsql immutable as $$
begin
  basis := p_basis;
  if basis = 'CBM' and p_cbm > 0 and p_rate_kg is not null and p_kg / p_cbm > p_heavy then
    basis := 'KG';
  end if;
  qty  := case basis when 'CBM' then p_cbm when 'KG' then p_kg else p_pcs end;
  unit := case basis when 'CBM' then p_rate_cbm when 'KG' then p_rate_kg else p_rate_pcs end;
  if unit is null then
    raise exception 'No % rate configured for this item', basis;
  end if;
  charge := greatest(round(qty * unit, 2), coalesce(p_min, 0));
end $$;

create or replace function trg_price_item() returns trigger language plpgsql as $$
declare
  v_receipt   lcl_receipts%rowtype;
  v_std       category_rates%rowtype;
  v_has_std   boolean;
  v_sp        customer_rates%rowtype;
  v_has_sp    boolean;
  v_threshold numeric;
  v_day       date;
  s_unit      numeric;  -- standard unit rate
  s_charge    numeric;  -- standard charge
  e           record;   -- effective (charged) result
begin
  if tg_op = 'UPDATE'
     and new.rate_id is not null              -- rate_id := null forces a re-price
     and new.category_id = old.category_id and new.cbm = old.cbm
     and new.weight_kg = old.weight_kg and new.pieces = old.pieces then
    return new;
  end if;

  select * into v_receipt from lcl_receipts where id = new.receipt_id;
  v_day := v_receipt.received_at::date;

  select r.* into v_std from category_rates r
   where r.category_id = new.category_id and r.branch_id = v_receipt.branch_id and r.effective_from <= v_day
   order by r.effective_from desc, r.created_at desc limit 1;
  v_has_std := found;

  select cr.* into v_sp from customer_rates cr
   where cr.customer_id = v_receipt.customer_id and cr.category_id = new.category_id
     and (cr.branch_id = v_receipt.branch_id or cr.branch_id is null)
     and cr.active and cr.valid_from <= v_day and (cr.valid_to is null or cr.valid_to >= v_day)
   order by (cr.branch_id is null), cr.valid_from desc, cr.created_at desc limit 1;
  v_has_sp := found;

  if not v_has_std and not v_has_sp then
    raise exception 'No rate configured for category % at this branch', new.category_id
      using errcode = 'P0001', hint = 'Add a rate under Settings → Rates';
  end if;
  if not v_has_std and v_has_sp and coalesce(v_sp.default_basis::text, '') = '' then
    raise exception 'Special rate needs a charge basis when no standard rate exists at this branch';
  end if;

  select coalesce(cc.heavy_kg_per_cbm, c.heavy_kg_per_cbm) into v_threshold
    from cargo_categories cc join companies c on c.id = cc.company_id where cc.id = new.category_id;

  if v_has_std then
    e := calc_charge(v_std.default_basis, new.cbm, new.weight_kg, new.pieces,
                     v_std.rate_cbm, v_std.rate_kg, v_std.rate_pcs, v_std.min_charge, v_threshold);
    s_unit := e.unit;
    s_charge := e.charge;
  end if;

  if v_has_sp then
    e := calc_charge(
      coalesce(v_sp.default_basis, v_std.default_basis), new.cbm, new.weight_kg, new.pieces,
      coalesce(v_sp.rate_cbm, v_std.rate_cbm), coalesce(v_sp.rate_kg, v_std.rate_kg),
      coalesce(v_sp.rate_pcs, v_std.rate_pcs), coalesce(v_sp.min_charge, v_std.min_charge, 0), v_threshold);
  end if;

  new.rate_id             := case when v_has_std then v_std.id end;
  new.special_rate_id     := case when v_has_sp then v_sp.id end;
  new.basis_applied       := e.basis;
  new.chargeable_qty      := e.qty;
  new.rate_usd            := e.unit;
  new.charge_usd          := e.charge;
  new.standard_rate_usd   := s_unit;
  new.standard_charge_usd := s_charge;
  new.discount_usd        := coalesce(s_charge - e.charge, 0);
  return new;
end $$;

-- Receipts: expose the discount total ------------------------------------
create or replace view v_receipt_summary with (security_invoker = true) as
select r.*,
       cu.name  as customer_name,
       cu.phone as customer_phone,
       b.code   as branch_code,
       b.name   as branch_name,
       agg.item_count,
       agg.loaded_count,
       agg.total_cbm,
       agg.total_kg,
       agg.total_packages,
       coalesce(p.paid_usd, 0)                       as paid_usd,
       r.total_charge_usd - coalesce(p.paid_usd, 0)  as balance_usd,
       ro.release_no,
       ro.released_at,
       ro.delivered_at,
       case
         when ro.delivered_at is not null then 'delivered'
         when ro.id is not null           then 'released'
         when agg.loaded_count = 0        then 'received'
         when agg.loaded_count < agg.item_count then 'partially_loaded'
         else case agg.min_rank
           when 1 then 'loaded' when 2 then 'loaded' when 3 then 'in_transit'
           when 4 then 'arrived' when 5 then 'under_customs' when 6 then 'cleared'
           else 'offloaded' end
       end as stage,
       agg.discount_usd,
       agg.special_count
  from lcl_receipts r
  join customers cu on cu.id = r.customer_id
  join branches b on b.id = r.branch_id
  left join release_orders ro on ro.receipt_id = r.id
  left join lateral (
    select count(*) item_count,
           count(i.container_id) loaded_count,
           coalesce(sum(i.cbm), 0) total_cbm,
           coalesce(sum(i.weight_kg), 0) total_kg,
           coalesce(sum(i.packages), 0) total_packages,
           min(container_stage_rank(c.status)) min_rank,
           coalesce(sum(i.discount_usd), 0) discount_usd,
           count(i.special_rate_id) special_count
      from lcl_receipt_items i left join containers c on c.id = i.container_id
     where i.receipt_id = r.id
  ) agg on true
  left join lateral (
    select sum(amount_usd) paid_usd from payments where receipt_id = r.id
  ) p on true;
