-- Default phone country code per company (forwarders outside Tanzania, e.g. Kenya = 254)
alter table companies add column default_dial_code text not null default '255' check (default_dial_code ~ '^[0-9]{1,4}$');
grant update (default_dial_code) on companies to authenticated;
grant select (default_dial_code) on companies to authenticated;

-- Customer phones are stored as full international digits (e.g. 255754000111, 254712000111).
-- Public tracking: compare full numbers when the customer types a country code, else the last 9 digits.
create or replace function track_receipt(p_receipt_no text, p_phone text)
returns table (company_name text, receipt_no text, customer_name text, branch_name text,
               received_at timestamptz, stage text, total_packages bigint, total_cbm numeric,
               container_no text, eta date)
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
         agg.pk, agg.cbm, agg.cno, agg.eta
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
