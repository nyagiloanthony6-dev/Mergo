-- =====================================================================
-- Mergo platform layer: super admin (Serengeti Labs) over many client companies
-- =====================================================================

-- Company lifecycle + subscription + contact details ------------------
alter table companies
  add column status          text not null default 'active' check (status in ('pending', 'active', 'suspended')),
  add column plan            text,
  add column monthly_fee_usd numeric(12,2) check (monthly_fee_usd >= 0),
  add column paid_until      date,
  add column phone           text,
  add column email           text,
  add column address         text,
  add column tin             text,
  add column platform_notes  text,          -- visible to super admin only (column privilege below)
  add column approved_at     timestamptz,
  add column suspended_at    timestamptz;

update companies set approved_at = created_at where status = 'active';

-- Super admins ---------------------------------------------------------
create table platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table platform_admins enable row level security;   -- no policies: service role only

create or replace function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;
grant execute on function is_super_admin() to authenticated;

-- Company of the signed-in user, regardless of status (for reading own profile/company)
create or replace function my_company_id() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from profiles where id = auth.uid()
$$;

-- Operational data is only reachable while the company is ACTIVE.
-- Every tenant RLS policy goes through this function, so pending or
-- suspended companies are locked out of all data in one place.
create or replace function current_company_id() returns uuid
language sql stable security definer set search_path = public as $$
  select p.company_id
    from profiles p join companies c on c.id = p.company_id
   where p.id = auth.uid() and c.status = 'active'
$$;

-- Users can always see their own profile and company (to show status pages)
drop policy if exists company_read on companies;
create policy company_read on companies for select to authenticated using (id = my_company_id());

drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated
  using (id = auth.uid() or company_id = current_company_id());

-- Company admins may edit their own profile fields, not status/plan/billing.
revoke update on companies from authenticated;
grant update (name, heavy_kg_per_cbm, phone, email, address, tin) on companies to authenticated;
revoke select on companies from authenticated, anon;
grant select (id, name, heavy_kg_per_cbm, created_at, status, plan, monthly_fee_usd, paid_until,
              phone, email, address, tin, approved_at, suspended_at) on companies to authenticated;

-- Self-service sign-up creates a PENDING company; super admin approves it.
create or replace function create_company(p_company_name text, p_full_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from profiles where id = auth.uid()) then
    raise exception 'You already belong to a company';
  end if;
  insert into companies (name, status) values (p_company_name, 'pending') returning id into v_company;
  insert into profiles (id, company_id, full_name, role) values (auth.uid(), v_company, p_full_name, 'admin');
  return v_company;
end $$;

-- Usage per company, for the super admin console (service role only)
create or replace view v_platform_company_usage as
select c.id,
       c.name,
       c.status,
       c.plan,
       c.monthly_fee_usd,
       c.paid_until,
       c.phone,
       c.email,
       c.created_at,
       c.approved_at,
       (select count(*) from profiles p where p.company_id = c.id)                                   as users,
       (select count(*) from branches b where b.company_id = c.id)                                   as branches,
       (select count(*) from lcl_receipts r where r.company_id = c.id)                               as receipts_total,
       (select count(*) from lcl_receipts r where r.company_id = c.id
          and r.received_at > now() - interval '30 days')                                            as receipts_30d,
       (select count(*) from containers k where k.company_id = c.id)                                 as containers_total,
       (select count(*) from containers k where k.company_id = c.id
          and k.created_at > now() - interval '30 days')                                             as containers_30d,
       (select coalesce(sum(i.cbm), 0) from lcl_receipt_items i where i.company_id = c.id
          and i.created_at > now() - interval '30 days')                                             as cbm_30d,
       greatest(
         (select max(created_at) from lcl_receipts r where r.company_id = c.id),
         (select max(created_at) from containers k where k.company_id = c.id),
         (select max(created_at) from payments y where y.company_id = c.id)
       )                                                                                             as last_activity
  from companies c;
revoke all on v_platform_company_usage from anon, authenticated;
