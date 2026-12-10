-- =====================================================================
-- Release notes: pickup authorisation issued to the customer once a
-- shipment is fully paid (any stage). The warehouse verifies the note
-- (number + code) and releases the goods when they are offloaded.
-- =====================================================================

create table release_notes (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null default current_company_id() references companies (id) on delete cascade,
  note_no          text,
  receipt_id       uuid not null references lcl_receipts (id) on delete restrict,
  verify_code      text not null default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  authorized_name  text,          -- person allowed to collect (default: the customer)
  authorized_id    text,          -- NIDA / passport / driving licence no.
  authorized_phone text,
  status           text not null default 'issued' check (status in ('issued', 'used', 'cancelled')),
  balance_at_issue numeric(12,2) not null default 0,   -- > 0 only when an admin issued it with a balance
  issued_at        timestamptz not null default now(),
  issued_by        uuid default auth.uid(),
  used_at          timestamptz,
  cancelled_at     timestamptz,
  cancel_reason    text,
  notes            text,
  unique (company_id, note_no)
);
create unique index release_notes_one_active on release_notes (receipt_id) where status <> 'cancelled';

create or replace function trg_release_note() returns trigger language plpgsql as $$
declare v_balance numeric;
begin
  select r.total_charge_usd - coalesce((select sum(amount_usd) from payments p where p.receipt_id = r.id), 0)
    into v_balance from lcl_receipts r where r.id = new.receipt_id;
  if v_balance > 0.009 and not is_admin() then
    raise exception 'Shipment is not fully paid (balance $%). Record the payment first.', round(v_balance, 2);
  end if;
  new.balance_at_issue := greatest(v_balance, 0);
  if new.note_no is null then
    new.note_no := 'RN-' || to_char(now(), 'YY')
      || lpad(next_doc_number(new.company_id, 'release_note:' || to_char(now(), 'YY'))::text, 6, '0');
  end if;
  return new;
end $$;
create trigger release_notes_before_insert before insert on release_notes
  for each row execute function trg_release_note();

alter table release_notes enable row level security;
create policy release_notes_tenant on release_notes for all to authenticated
  using (company_id = current_company_id()) with check (company_id = current_company_id());
grant all on release_notes to authenticated;

alter table release_orders add column release_note_id uuid references release_notes (id);

-- Receipts: expose the active release note (columns appended at the end) --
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
       agg.special_count,
       rn.id          as release_note_id,
       rn.note_no     as release_note_no,
       rn.status      as release_note_status,
       rn.issued_at   as release_note_issued_at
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
  ) p on true
  left join lateral (
    select id, note_no, status, issued_at from release_notes n
     where n.receipt_id = r.id and n.status <> 'cancelled'
     order by issued_at desc limit 1
  ) rn on true;

-- Shipments tracker: add release note (appended) ------------------------
create or replace view v_shipments with (security_invoker = true) as
select
  'LCL'::text as kind, r.id, r.company_id, r.receipt_no as shipment_no, r.customer_id, r.customer_name, r.customer_phone,
  r.branch_id, r.branch_code, r.branch_name, r.received_at,
  r.total_packages::numeric as packages, r.total_cbm::numeric as cbm, r.total_kg::numeric as kg,
  it.items as goods, ct.container_nos, ct.container_types, ct.seal_nos,
  bl.bl_nos, bl.bl_id, bl.booking_no, bl.shipping_line, bl.vessel, bl.voyage, bl.port_of_loading,
  bl.etd, bl.eta, bl.sailed_at, bl.arrived_at, bl.pad_status::text as pad_status,
  r.stage as status, r.total_charge_usd as charge_usd, coalesce(r.discount_usd, 0) as discount_usd,
  r.paid_usd, r.balance_usd,
  case when r.total_charge_usd <= 0 then 'no_charge'
       when r.balance_usd <= 0.009 then 'paid'
       when r.paid_usd > 0 then 'partial'
       else 'unpaid' end as payment_status,
  r.release_no, r.delivered_at, r.notes,
  r.release_note_no
from v_receipt_summary r
left join lateral (select string_agg(item_name, ', ' order by created_at) items from lcl_receipt_items where receipt_id = r.id) it on true
left join lateral (
  select string_agg(distinct c.container_no, ', ') container_nos, string_agg(distinct c.type_code, ', ') container_types,
         string_agg(distinct c.seal_no, ', ') seal_nos
    from lcl_receipt_items i join containers c on c.id = i.container_id where i.receipt_id = r.id
) ct on true
left join lateral (
  select string_agg(distinct b.bl_no, ', ') bl_nos, (array_agg(b.id order by b.eta nulls last))[1] bl_id,
         max(b.booking_no) booking_no, max(b.shipping_line) shipping_line, max(b.vessel) vessel, max(b.voyage) voyage,
         max(b.port_of_loading) port_of_loading, min(b.etd) etd, max(b.eta) eta, min(b.sailed_at) sailed_at,
         max(b.arrived_at) arrived_at, min(b.pad_status) pad_status
    from lcl_receipt_items i join containers c on c.id = i.container_id join bills_of_lading b on b.id = c.bl_id
   where i.receipt_id = r.id
) bl on true
union all
select
  'FCL'::text, c.id, c.company_id, c.container_no, c.fcl_customer_id, c.fcl_customer_name, c.fcl_customer_phone,
  c.branch_id, c.branch_code, c.branch_name, c.created_at,
  c.total_packages::numeric, c.total_cbm::numeric, c.total_kg::numeric,
  coalesce(c.fcl_goods_description, (select string_agg(description, ', ') from fcl_container_items where container_id = c.id)),
  c.container_no, c.type_code, c.seal_no,
  b.bl_no, b.id, b.booking_no, b.shipping_line, b.vessel, b.voyage, b.port_of_loading,
  b.etd, b.eta, b.sailed_at, coalesce(c.arrived_at, b.arrived_at), b.pad_status::text,
  c.status::text, coalesce(fb.charge_usd, 0), 0::numeric, coalesce(fb.paid_usd, 0), coalesce(fb.balance_usd, 0),
  case when coalesce(fb.charge_usd, 0) <= 0 then 'no_charge'
       when fb.balance_usd <= 0.009 then 'paid'
       when fb.paid_usd > 0 then 'partial'
       else 'unpaid' end,
  null::text, c.delivered_at, c.notes,
  null::text
from v_container_summary c
left join bills_of_lading b on b.id = c.bl_id
left join v_fcl_balance fb on fb.container_id = c.id
where c.mode = 'FCL';

-- Public tracking: also show the release note -----------------------------
drop function if exists track_receipt(text, text);
create function track_receipt(p_receipt_no text, p_phone text)
returns table (company_name text, receipt_no text, customer_name text, branch_name text,
               received_at timestamptz, stage text, total_packages bigint, total_cbm numeric,
               container_no text, eta date, release_note_no text, fully_paid boolean)
language sql stable security definer set search_path = public as $$
  select co.name, r.receipt_no, cu.name, b.name, r.received_at,
         case
           when ro.delivered_at is not null then 'delivered'
           when ro.id is not null then 'released'
           when agg.loaded = 0 then 'received'
           when agg.loaded < agg.cnt then 'partially_loaded'
           else case agg.min_rank when 1 then 'loaded' when 2 then 'loaded' when 3 then 'in_transit'
                 when 4 then 'arrived' when 5 then 'under_customs' when 6 then 'cleared' else 'offloaded' end
         end,
         agg.pk, agg.cbm, agg.cno, agg.eta,
         (select n.note_no from release_notes n where n.receipt_id = r.id and n.status <> 'cancelled' order by n.issued_at desc limit 1),
         r.total_charge_usd - coalesce((select sum(amount_usd) from payments p where p.receipt_id = r.id), 0) <= 0.009
    from lcl_receipts r
    join customers cu on cu.id = r.customer_id
    join companies co on co.id = r.company_id
    join branches b on b.id = r.branch_id
    left join release_orders ro on ro.receipt_id = r.id
    cross join lateral (
      select count(*) cnt, count(i.container_id) loaded, sum(i.packages) pk, sum(i.cbm) cbm,
             min(container_stage_rank(c.status)) min_rank,
             string_agg(distinct c.container_no, ', ') cno, max(bl.eta) eta
        from lcl_receipt_items i
        left join containers c on c.id = i.container_id
        left join bills_of_lading bl on bl.id = c.bl_id
       where i.receipt_id = r.id
    ) agg
   where upper(r.receipt_no) = upper(trim(p_receipt_no))
     and co.status = 'active'
     and length(regexp_replace(p_phone, '\D', '', 'g')) >= 9
     and (
       case when trim(p_phone) ~ '^(\+|00)'
            then cu.phone = regexp_replace(regexp_replace(trim(p_phone), '^00', ''), '\D', '', 'g')
            else right(cu.phone, 9) = right(regexp_replace(p_phone, '\D', '', 'g'), 9)
       end)
   limit 1
$$;
grant execute on function track_receipt(text, text) to anon, authenticated;
