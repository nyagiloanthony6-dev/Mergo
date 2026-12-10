-- =====================================================================
-- One row per shipment: each LCL receipt and each FCL container,
-- with customer, cargo, container, BL / vessel, dates, money and status.
-- =====================================================================
create or replace view v_shipments with (security_invoker = true) as
-- LCL: one row per receipt -----------------------------------------------
select
  'LCL'::text                         as kind,
  r.id                                as id,
  r.company_id,
  r.receipt_no                        as shipment_no,
  r.customer_id,
  r.customer_name,
  r.customer_phone,
  r.branch_id,
  r.branch_code,
  r.branch_name,
  r.received_at,
  r.total_packages::numeric           as packages,
  r.total_cbm::numeric                as cbm,
  r.total_kg::numeric                 as kg,
  it.items                            as goods,
  ct.container_nos,
  ct.container_types,
  ct.seal_nos,
  bl.bl_nos,
  bl.bl_id,
  bl.booking_no,
  bl.shipping_line,
  bl.vessel,
  bl.voyage,
  bl.port_of_loading,
  bl.etd,
  bl.eta,
  bl.sailed_at,
  bl.arrived_at,
  bl.pad_status::text                 as pad_status,
  r.stage                             as status,
  r.total_charge_usd                  as charge_usd,
  coalesce(r.discount_usd, 0)         as discount_usd,
  r.paid_usd,
  r.balance_usd,
  case when r.total_charge_usd <= 0 then 'no_charge'
       when r.balance_usd <= 0.009 then 'paid'
       when r.paid_usd > 0 then 'partial'
       else 'unpaid' end              as payment_status,
  r.release_no,
  r.delivered_at,
  r.notes
from v_receipt_summary r
left join lateral (
  select string_agg(item_name, ', ' order by created_at) items
    from lcl_receipt_items where receipt_id = r.id
) it on true
left join lateral (
  select string_agg(distinct c.container_no, ', ') container_nos,
         string_agg(distinct c.type_code, ', ')    container_types,
         string_agg(distinct c.seal_no, ', ')      seal_nos
    from lcl_receipt_items i join containers c on c.id = i.container_id
   where i.receipt_id = r.id
) ct on true
left join lateral (
  select string_agg(distinct b.bl_no, ', ') bl_nos,
         (array_agg(b.id order by b.eta nulls last))[1] bl_id,
         max(b.booking_no) booking_no, max(b.shipping_line) shipping_line,
         max(b.vessel) vessel, max(b.voyage) voyage, max(b.port_of_loading) port_of_loading,
         min(b.etd) etd, max(b.eta) eta, min(b.sailed_at) sailed_at, max(b.arrived_at) arrived_at,
         min(b.pad_status) pad_status
    from lcl_receipt_items i
    join containers c on c.id = i.container_id
    join bills_of_lading b on b.id = c.bl_id
   where i.receipt_id = r.id
) bl on true

union all

-- FCL: one row per container ---------------------------------------------
select
  'FCL'::text,
  c.id,
  c.company_id,
  c.container_no,
  c.fcl_customer_id,
  c.fcl_customer_name,
  c.fcl_customer_phone,
  c.branch_id,
  c.branch_code,
  c.branch_name,
  c.created_at,
  c.total_packages::numeric,
  c.total_cbm::numeric,
  c.total_kg::numeric,
  coalesce(c.fcl_goods_description, (select string_agg(description, ', ') from fcl_container_items where container_id = c.id)),
  c.container_no,
  c.type_code,
  c.seal_no,
  b.bl_no,
  b.id,
  b.booking_no,
  b.shipping_line,
  b.vessel,
  b.voyage,
  b.port_of_loading,
  b.etd,
  b.eta,
  b.sailed_at,
  coalesce(c.arrived_at, b.arrived_at),
  b.pad_status::text,
  c.status::text,
  coalesce(fb.charge_usd, 0),
  0::numeric,
  coalesce(fb.paid_usd, 0),
  coalesce(fb.balance_usd, 0),
  case when coalesce(fb.charge_usd, 0) <= 0 then 'no_charge'
       when fb.balance_usd <= 0.009 then 'paid'
       when fb.paid_usd > 0 then 'partial'
       else 'unpaid' end,
  null::text,
  c.delivered_at,
  c.notes
from v_container_summary c
left join bills_of_lading b on b.id = c.bl_id
left join v_fcl_balance fb on fb.container_id = c.id
where c.mode = 'FCL';

grant select on v_shipments to authenticated;
