-- =====================================================================
-- Branch addresses & contacts; destination (pickup) warehouses
-- =====================================================================
alter table branches
  add column kind           text not null default 'origin' check (kind in ('origin', 'destination')),
  add column city           text,
  add column address        text,
  add column contact_person text,
  add column phone          text,
  add column phone2         text,
  add column whatsapp       text,
  add column email          text,
  add column opening_hours  text;

-- Goods are received and containers stuffed only at origin branches
create or replace function trg_origin_branch_only() returns trigger language plpgsql as $$
begin
  if (select kind from branches where id = new.branch_id) <> 'origin' then
    raise exception 'Choose an origin branch (goods are received / containers stuffed at origin warehouses)';
  end if;
  return new;
end $$;
create trigger lcl_receipts_origin_branch before insert or update of branch_id on lcl_receipts
  for each row execute function trg_origin_branch_only();
create trigger containers_origin_branch before insert or update of branch_id on containers
  for each row execute function trg_origin_branch_only();

-- Where the customer collects (printed on the release note)
alter table release_notes add column pickup_branch_id uuid references branches (id);
