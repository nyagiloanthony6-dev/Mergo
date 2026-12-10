-- =====================================================================
-- Export workflow: master BL → booking → containers → export charges →
-- gate-in / loaded on vessel → sailed → BL release (telex / original /
-- seaway) → documents → hand-over to Dar for pre-arrival declaration (PAD)
-- =====================================================================

-- BL stages ------------------------------------------------------------
create type bl_stage        as enum ('draft', 'booked', 'gated_in', 'on_board', 'sailed', 'arrived');
create type bl_release_type as enum ('telex', 'original', 'seaway');
create type pad_status      as enum ('not_started', 'sent_to_dar', 'lodged');

alter table bills_of_lading
  add column stage             bl_stage not null default 'draft',
  add column booking_no        text,
  add column booking_date      date,
  add column freight_terms     text not null default 'prepaid' check (freight_terms in ('prepaid', 'collect')),
  add column containers_booked text,                 -- e.g. "3 x 40HQ, 1 x 20GP"
  add column si_cutoff         timestamptz,          -- shipping instructions cut-off
  add column cy_cutoff         timestamptz,          -- container yard / VGM cut-off
  add column booked_at         timestamptz,
  add column gated_in_at       timestamptz,
  add column on_board_date     date,                 -- "shipped on board" date on the BL
  add column sailed_at         timestamptz,          -- actual departure (ATD)
  add column arrived_at        timestamptz,          -- actual arrival Dar (ATA)
  -- BL release
  add column release_type      bl_release_type not null default 'telex',
  add column bl_draft_at       timestamptz,
  add column bl_final_at       timestamptz,
  add column telex_released_at timestamptz,
  add column obl_courier       text,
  add column obl_tracking      text,
  add column obl_dispatched_at date,
  add column obl_received_at   date,
  -- hand-over to Dar / pre-arrival declaration
  add column docs_sent_at      timestamptz,
  add column docs_sent_by      uuid,
  add column pad_status        pad_status not null default 'not_started',
  add column pad_reference     text,
  add column pad_lodged_at     timestamptz;

-- BLs that already have departed containers start at the matching stage
update bills_of_lading bl set stage = 'sailed', sailed_at = coalesce(
    (select min(departed_at) from containers c where c.bl_id = bl.id), now())
 where exists (select 1 from containers c where c.bl_id = bl.id
                 and c.status in ('in_transit', 'arrived', 'under_customs', 'cleared', 'offloaded', 'delivered', 'empty_returned'));

-- Container port milestones ------------------------------------------------
alter table containers
  add column gate_in_at          timestamptz,   -- delivered to port / CY
  add column loaded_on_vessel_at timestamptz,
  add column vgm_kg              numeric(10,2) check (vgm_kg >= 0);

-- v_container_summary was created with c.* expanded at the time, so recreate it to include the new columns
drop view if exists v_container_summary;
create view v_container_summary with (security_invoker = true) as
select c.*,
       ct.name   as type_name,
       ct.max_cbm,
       ct.max_kg,
       b.code    as branch_code,
       b.name    as branch_name,
       bl.bl_no,
       fc.name   as fcl_customer_name,
       fc.phone  as fcl_customer_phone,
       coalesce(l.cbm, f.cbm, 0)            as total_cbm,
       coalesce(l.weight_kg, f.weight_kg, 0) as total_kg,
       coalesce(l.packages, f.packages, 0)  as total_packages,
       coalesce(l.items, f.items, 0)        as item_count,
       coalesce(l.customers, case when c.mode = 'FCL' then 1 else 0 end) as customer_count
  from containers c
  join container_types ct on ct.code = c.type_code
  join branches b on b.id = c.branch_id
  left join bills_of_lading bl on bl.id = c.bl_id
  left join customers fc on fc.id = c.fcl_customer_id
  left join lateral (
    select sum(i.cbm) cbm, sum(i.weight_kg) weight_kg, sum(i.packages) packages,
           count(*) items, count(distinct r.customer_id) customers
      from lcl_receipt_items i join lcl_receipts r on r.id = i.receipt_id
     where i.container_id = c.id
  ) l on c.mode = 'LCL'
  left join lateral (
    select sum(cbm) cbm, sum(weight_kg) weight_kg, sum(packages) packages, count(*) items
      from fcl_container_items where container_id = c.id
  ) f on c.mode = 'FCL';
grant select on v_container_summary to authenticated;

-- Documents: more types + link to a customer's receipt (LCL commercial invoices)
alter table documents alter column doc_type type text using doc_type::text;
drop type document_type;
alter table documents add constraint documents_doc_type_check check (doc_type in (
  'booking_confirmation', 'packing_list', 'commercial_invoice', 'bl_draft', 'bill_of_lading',
  'telex_release', 'original_bl', 'certificate_of_origin', 'export_declaration', 'vgm',
  'charge_invoice', 'pre_arrival_declaration', 'other'));
alter table documents
  add column receipt_id uuid references lcl_receipts (id) on delete set null,
  add column note       text;
create index on documents (bl_id);
create index on documents (container_id);

-- Export charges (costs paid at origin: freight, THC, BL fee …) ----------
create table export_charges (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default current_company_id() references companies (id) on delete cascade,
  bl_id        uuid not null references bills_of_lading (id) on delete cascade,
  container_id uuid references containers (id) on delete set null,   -- null = whole BL
  charge_type  text not null,
  vendor       text,                     -- shipping line, agent, trucker …
  invoice_no   text,
  currency     text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  amount       numeric(14,2) not null check (amount >= 0),
  fx_rate      numeric(14,6) check (fx_rate > 0),   -- units of currency per 1 USD
  amount_usd   numeric(14,2),
  paid         boolean not null default false,
  paid_at      date,
  notes        text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index on export_charges (bl_id);

create or replace function trg_export_charge_usd() returns trigger language plpgsql as $$
begin
  if new.currency = 'USD' then
    new.fx_rate := null;
    new.amount_usd := new.amount;
  else
    if new.fx_rate is null then
      raise exception 'Enter the exchange rate (% per 1 USD)', new.currency;
    end if;
    new.amount_usd := round(new.amount / new.fx_rate, 2);
  end if;
  if new.paid and new.paid_at is null then new.paid_at := current_date; end if;
  if not new.paid then new.paid_at := null; end if;
  return new;
end $$;
create trigger export_charges_usd before insert or update on export_charges
  for each row execute function trg_export_charge_usd();

alter table export_charges enable row level security;
create policy export_charges_tenant on export_charges for all to authenticated
  using (company_id = current_company_id()) with check (company_id = current_company_id());
grant all on export_charges to authenticated;

-- BL summary: totals, document readiness, cost vs revenue ----------------
create or replace view v_bl_summary with (security_invoker = true) as
with docs as (
  select coalesce(d.bl_id, c.bl_id) as bl_id, d.doc_type, d.receipt_id, d.container_id
    from documents d left join containers c on c.id = d.container_id
   where coalesce(d.bl_id, c.bl_id) is not null
)
select bl.*,
       coalesce(k.containers, 0)        as container_count,
       coalesce(k.lcl, 0)               as lcl_count,
       coalesce(k.fcl, 0)               as fcl_count,
       coalesce(k.sealed, 0)            as sealed_count,
       coalesce(k.gated, 0)             as gated_count,
       coalesce(k.on_vessel, 0)         as on_vessel_count,
       coalesce(k.types, '')            as container_types,
       coalesce(l.cbm, 0) + coalesce(f.cbm, 0)           as total_cbm,
       coalesce(l.kg, 0) + coalesce(f.kg, 0)             as total_kg,
       coalesce(l.packages, 0) + coalesce(f.packages, 0) as total_packages,
       coalesce(l.receipts, 0)          as receipt_count,
       coalesce(l.customers, 0) + coalesce(k.fcl, 0) as consignee_count,
       -- documents
       exists (select 1 from docs where docs.bl_id = bl.id and doc_type = 'booking_confirmation') as has_booking_doc,
       exists (select 1 from docs where docs.bl_id = bl.id and doc_type = 'bl_draft')            as has_bl_draft,
       exists (select 1 from docs where docs.bl_id = bl.id and doc_type = 'bill_of_lading')      as has_bl_final,
       exists (select 1 from docs where docs.bl_id = bl.id and doc_type = 'packing_list')        as has_signed_packing_list,
       exists (select 1 from docs where docs.bl_id = bl.id and doc_type in ('telex_release', 'original_bl'))
         or bl.telex_released_at is not null or bl.obl_dispatched_at is not null
         or bl.release_type = 'seaway' and bl.bl_final_at is not null                         as has_release,
       (select count(*) from docs where docs.bl_id = bl.id and doc_type = 'commercial_invoice')  as invoice_docs,
       (select count(distinct receipt_id) from docs where docs.bl_id = bl.id
          and doc_type = 'commercial_invoice' and receipt_id is not null)                       as receipts_with_invoice,
       (select count(distinct docs.container_id) from docs join containers c2 on c2.id = docs.container_id
         where docs.bl_id = bl.id and doc_type = 'commercial_invoice' and c2.mode = 'FCL')      as fcl_with_invoice,
       -- money
       coalesce(ch.cost_usd, 0)         as export_cost_usd,
       coalesce(ch.unpaid_usd, 0)       as export_unpaid_usd,
       coalesce(l.revenue, 0) + coalesce(k.fcl_revenue, 0) as revenue_usd,
       coalesce(l.revenue, 0) + coalesce(k.fcl_revenue, 0) - coalesce(ch.cost_usd, 0) as margin_usd
  from bills_of_lading bl
  left join lateral (
    select count(*) containers,
           count(*) filter (where mode = 'LCL') lcl,
           count(*) filter (where mode = 'FCL') fcl,
           count(*) filter (where status <> 'stuffing') sealed,
           count(*) filter (where gate_in_at is not null) gated,
           count(*) filter (where loaded_on_vessel_at is not null) on_vessel,
           string_agg(type_code, ', ' order by type_code) types,
           sum(fcl_freight_usd) filter (where mode = 'FCL') fcl_revenue
      from containers where bl_id = bl.id
  ) k on true
  left join lateral (
    select sum(i.cbm) cbm, sum(i.weight_kg) kg, sum(i.packages) packages, sum(i.charge_usd) revenue,
           count(distinct i.receipt_id) receipts, count(distinct r.customer_id) customers
      from lcl_receipt_items i
      join containers c on c.id = i.container_id
      join lcl_receipts r on r.id = i.receipt_id
     where c.bl_id = bl.id
  ) l on true
  left join lateral (
    select sum(fi.cbm) cbm, sum(fi.weight_kg) kg, sum(fi.packages) packages
      from fcl_container_items fi join containers c on c.id = fi.container_id
     where c.bl_id = bl.id
  ) f on true
  left join lateral (
    select sum(amount_usd) cost_usd, sum(amount_usd) filter (where not paid) unpaid_usd
      from export_charges where bl_id = bl.id
  ) ch on true;
