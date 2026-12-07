-- =====================================================================
-- PHILLIS TOUCH BEAUTY STUDIO — SUPABASE SCHEMA
-- ---------------------------------------------------------------------
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- It is idempotent for tables/policies created with IF NOT EXISTS, but
-- is intended for a fresh project.
--
-- Security model
--   • Public (anon) visitors can READ services, categories, settings,
--     working hours and blocked dates — nothing personal.
--   • Public visitors can NOT read bookings or customers. They can only
--     create a booking through create_booking(), which validates every
--     rule server-side and locks the day to prevent double bookings.
--   • Busy time ranges are exposed through get_busy_ranges() with no
--     names, phones or services attached.
--   • Signed-in users listed in admin_users can manage everything.
-- Studio time zone: Africa/Accra (GMT+0, no daylight saving).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- TABLES
-- ---------------------------------------------------------------------

create table if not exists public.service_categories (
  id          text primary key,
  name        text not null,
  is_addon    boolean not null default false,
  sort        int not null default 0
);

create table if not exists public.services (
  id                text primary key,
  category_id       text not null references public.service_categories(id) on update cascade,
  name              text not null,
  description       text,
  price_type        text not null check (price_type in ('fixed','range','range_plus','from')),
  price_min         numeric(10,2) not null check (price_min >= 0),
  price_max         numeric(10,2) check (price_max is null or price_max >= price_min),
  unit              text check (unit in ('each')),
  group_key         text,             -- e.g. 'acrylic-tip' (one size per booking)
  group_name        text,
  requires_group    text,             -- add-on only valid with a service in this group
  is_addon          boolean not null default false,
  duration_minutes  int check (duration_minutes is null or duration_minutes between 0 and 600),
  active            boolean not null default true,
  sort              int not null default 0,
  updated_at        timestamptz not null default now()
);

-- One row only (id = 1). Booking rules set by the owner in the dashboard.
create table if not exists public.business_settings (
  id                        int primary key default 1 check (id = 1),
  slot_interval_minutes     int not null default 30 check (slot_interval_minutes between 5 and 240),
  buffer_minutes            int not null default 0  check (buffer_minutes between 0 and 240),
  min_notice_hours          int not null default 2  check (min_notice_hours between 0 and 720),
  max_advance_days          int not null default 60 check (max_advance_days between 1 and 365),
  -- Deliberately NULL: online booking stays closed until the owner sets it.
  default_duration_minutes  int check (default_duration_minutes is null or default_duration_minutes between 10 and 600),
  require_approval          boolean not null default true,
  -- Deposit to secure a date: % of the lowest estimate, paid by MoMo.
  -- Unpaid requests release their slot after deposit_hold_hours.
  deposit_percent           int not null default 50 check (deposit_percent between 0 and 100),
  deposit_hold_hours        int not null default 12 check (deposit_hold_hours between 1 and 168),
  -- Home service: offered or not. The travel fee is quoted per location by the studio.
  home_service_enabled      boolean not null default true,
  updated_at                timestamptz not null default now()
);

-- Working hours per weekday (0 = Sunday … 6 = Saturday).
-- Seeded CLOSED: the owner sets real hours in the dashboard.
create table if not exists public.availability (
  weekday     smallint primary key check (weekday between 0 and 6),
  is_open     boolean not null default false,
  open_time   time,
  close_time  time,
  check (not is_open or (open_time is not null and close_time is not null and open_time < close_time))
);

create table if not exists public.blocked_dates (
  date        date primary key,
  reason      text,
  created_at  timestamptz not null default now()
);

create table if not exists public.customers (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null,
  phone       text not null unique,
  email       text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.bookings (
  id                    uuid primary key default gen_random_uuid(),
  reference             text not null unique,
  customer_id           uuid references public.customers(id) on delete set null,
  customer_name         text not null,
  customer_phone        text not null,
  customer_email        text,
  items                 jsonb not null,            -- snapshot of services + prices at booking time
  appointment_date      date not null,
  start_time            time not null,
  starts_at             timestamptz not null,
  ends_at               timestamptz not null,
  blocked_until         timestamptz not null,      -- ends_at + buffer
  duration_minutes      int not null,
  estimate_min          numeric(10,2) not null,
  estimate_max          numeric(10,2) not null,
  estimate_open         boolean not null default false,
  notes                 text,
  reference_image_path  text,
  status                text not null default 'pending'
                        check (status in ('pending','confirmed','rejected','cancelled','completed','no_show','expired')),
  deposit_amount        numeric(10,2) not null default 0,
  deposit_status        text not null default 'none'
                        check (deposit_status in ('none','awaiting','paid','waived')),
  deposit_paid_at       timestamptz,
  hold_expires_at       timestamptz,               -- unpaid request releases its slot after this
  visit_type            text not null default 'studio' check (visit_type in ('studio','home')),
  home_address          text,                      -- required when visit_type = 'home'
  home_landmark         text,
  admin_note            text,
  source                text not null default 'website',
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  status_changed_at     timestamptz not null default now(),
  -- Hard guarantee: two confirmed bookings can never overlap.
  -- (Unpaid holds expire, so they are checked by the guard trigger below.)
  constraint bookings_no_overlap exclude using gist (
    tstzrange(starts_at, blocked_until, '[)') with &&
  ) where (status = 'confirmed')
);

-- Upgrade path for databases created before deposits were added (safe to re-run).
alter table public.business_settings add column if not exists deposit_percent int not null default 50;
alter table public.business_settings add column if not exists deposit_hold_hours int not null default 12;
alter table public.bookings add column if not exists deposit_amount numeric(10,2) not null default 0;
alter table public.bookings add column if not exists deposit_status text not null default 'none';
alter table public.bookings add column if not exists deposit_paid_at timestamptz;
alter table public.bookings add column if not exists hold_expires_at timestamptz;
-- Upgrade path for home service (safe to re-run).
alter table public.business_settings add column if not exists home_service_enabled boolean not null default true;
alter table public.bookings add column if not exists visit_type text not null default 'studio';
alter table public.bookings add column if not exists home_address text;
alter table public.bookings add column if not exists home_landmark text;
alter table public.bookings drop constraint if exists bookings_visit_type_check;
alter table public.bookings add constraint bookings_visit_type_check check (visit_type in ('studio','home'));
alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('pending','confirmed','rejected','cancelled','completed','no_show','expired'));
alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap exclude using gist (
  tstzrange(starts_at, blocked_until, '[)') with &&) where (status = 'confirmed');

-- A booking holds its time while it is confirmed, or pending with an unexpired hold.
create or replace function public.booking_is_active(b public.bookings)
returns boolean language sql stable as $fn$
  select b.status = 'confirmed'
      or (b.status = 'pending' and (b.hold_expires_at is null or b.hold_expires_at > now()));
$fn$;

-- No two active bookings may overlap (covers new requests, re-activation and late deposits).
create or replace function public.guard_booking_overlap()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if new.status in ('pending','confirmed')
     and (tg_op = 'INSERT' or new.status is distinct from old.status
          or new.starts_at is distinct from old.starts_at or new.blocked_until is distinct from old.blocked_until) then
    if exists (
      select 1 from public.bookings o
      where o.id <> new.id and public.booking_is_active(o)
        and tstzrange(o.starts_at, o.blocked_until, '[)') && tstzrange(new.starts_at, new.blocked_until, '[)')
    ) then
      raise exception 'SLOT_TAKEN: bookings_no_overlap';
    end if;
  end if;
  return new;
end $fn$;
drop trigger if exists bookings_guard_overlap on public.bookings;
create trigger bookings_guard_overlap before insert or update on public.bookings
  for each row execute function public.guard_booking_overlap();

-- Mark unpaid requests whose hold has run out as expired (frees the slot for good).
create or replace function public.expire_unpaid_bookings()
returns int language plpgsql security definer set search_path = public as $fn$
declare n int;
begin
  update public.bookings set status = 'expired'
  where status = 'pending' and deposit_status = 'awaiting' and hold_expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $fn$;

create index if not exists bookings_date_idx   on public.bookings (appointment_date);
create index if not exists bookings_status_idx on public.bookings (status);
create index if not exists bookings_phone_idx  on public.bookings (customer_phone);

create table if not exists public.admin_users (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  role        text not null default 'owner' check (role in ('owner','staff')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- HELPERS & TRIGGERS
-- ---------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_table_name = 'bookings' and new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_bookings_touch on public.bookings;
create trigger trg_bookings_touch before update on public.bookings
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_services_touch on public.services;
create trigger trg_services_touch before update on public.services
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_settings_touch on public.business_settings;
create trigger trg_settings_touch before update on public.business_settings
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_customers_touch on public.customers;
create trigger trg_customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ---------------------------------------------------------------------

alter table public.service_categories enable row level security;
alter table public.services           enable row level security;
alter table public.business_settings  enable row level security;
alter table public.availability       enable row level security;
alter table public.blocked_dates      enable row level security;
alter table public.customers          enable row level security;
alter table public.bookings           enable row level security;
alter table public.admin_users        enable row level security;

-- Public catalogue & schedule: read-only for everyone, write for admins.
do $$
declare t text;
begin
  foreach t in array array['service_categories','services','business_settings','availability','blocked_dates'] loop
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format('create policy "admin write" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Private data: admins only. (Public inserts go through create_booking.)
drop policy if exists "admin all" on public.bookings;
create policy "admin all" on public.bookings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin all" on public.customers;
create policy "admin all" on public.customers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "self read" on public.admin_users;
create policy "self read" on public.admin_users for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- PUBLIC FUNCTIONS
-- ---------------------------------------------------------------------

-- Busy ranges for the booking calendar. No personal data.
create or replace function public.get_busy_ranges(p_from date, p_to date)
returns table (starts_at timestamptz, blocked_until timestamptz)
language sql stable security definer set search_path = public as $$
  select b.starts_at, b.blocked_until
  from public.bookings b
  where public.booking_is_active(b)
    and b.appointment_date between p_from and least(p_to, p_from + 62);
$$;

-- Create a booking. Every rule is validated here; the client is never trusted.
-- (The older 8-argument version is dropped so only one signature exists.)
drop function if exists public.create_booking(jsonb, date, text, text, text, text, text, text);
create or replace function public.create_booking(
  p_items                jsonb,      -- [{ "id": "gel-natural", "qty": 1 }, …]
  p_date                 date,
  p_time                 text,       -- 'HH:MM'
  p_full_name            text,
  p_phone                text,
  p_email                text default null,
  p_notes                text default null,
  p_reference_image_path text default null,
  p_visit_type           text default 'studio',  -- 'studio' | 'home'
  p_home_address         text default null,
  p_home_landmark        text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s          public.business_settings;
  h          public.availability;
  r          record;
  v_phone    text;
  v_time     time;
  v_dur      int := 0;
  v_has_main boolean := false;
  v_min      numeric := 0;
  v_max      numeric := 0;
  v_open     boolean := false;
  v_items    jsonb := '[]'::jsonb;
  v_groups   text[] := '{}';
  v_requires text[] := '{}';
  v_count    int;
  v_start    timestamptz;
  v_end      timestamptz;
  v_until    timestamptz;
  v_start_m  int;
  v_customer uuid;
  v_ref      text;
  v_status   text;
  v_image    text;
  v_deposit  numeric := 0;
  v_hold     timestamptz;
begin
  -- 1. Input validation ------------------------------------------------
  if coalesce(length(trim(p_full_name)), 0) < 2 or length(p_full_name) > 120 then
    raise exception 'INVALID_NAME';
  end if;
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  if length(regexp_replace(v_phone, '\D', '', 'g')) < 9 or length(v_phone) > 16 then
    raise exception 'INVALID_PHONE';
  end if;
  if nullif(trim(p_email), '') is not null and p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'INVALID_EMAIL';
  end if;
  if length(coalesce(p_notes, '')) > 2000 then
    raise exception 'NOTES_TOO_LONG';
  end if;
  if coalesce(p_visit_type, 'studio') not in ('studio', 'home') then
    raise exception 'INVALID_VISIT_TYPE';
  end if;
  if p_visit_type = 'home' and (coalesce(length(trim(p_home_address)), 0) < 5
     or length(p_home_address) > 300 or length(coalesce(p_home_landmark, '')) > 200) then
    raise exception 'INVALID_ADDRESS';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 20 then
    raise exception 'NO_SERVICES';
  end if;
  begin
    v_time := p_time::time;
  exception when others then
    raise exception 'INVALID_TIME';
  end;

  -- 2. Schedule rules ---------------------------------------------------
  select * into s from public.business_settings where id = 1;
  if not found or s.default_duration_minutes is null then
    raise exception 'BOOKING_NOT_CONFIGURED';
  end if;
  if p_visit_type = 'home' and not s.home_service_enabled then
    raise exception 'HOME_SERVICE_OFF';
  end if;

  select * into h from public.availability where weekday = extract(dow from p_date)::int;
  if not found or not h.is_open then
    raise exception 'DAY_CLOSED';
  end if;
  if exists (select 1 from public.blocked_dates where date = p_date) then
    raise exception 'DATE_BLOCKED';
  end if;
  if p_date > (now() at time zone 'Africa/Accra')::date + s.max_advance_days then
    raise exception 'TOO_FAR_AHEAD';
  end if;

  -- 3. Services, prices & duration (from the database, not the client) --
  select count(distinct it->>'id') into v_count from jsonb_array_elements(p_items) it;
  if v_count <> jsonb_array_length(p_items) then
    raise exception 'DUPLICATE_SERVICE';
  end if;

  v_count := 0;
  for r in
    select sv.*,
           case when sv.unit = 'each'
                then greatest(1, least(20, coalesce((it->>'qty')::int, 1)))
                else 1 end as qty
    from jsonb_array_elements(p_items) it
    join public.services sv on sv.id = it->>'id' and sv.active
  loop
    v_count := v_count + 1;
    if r.is_addon then
      v_dur := v_dur + coalesce(r.duration_minutes, 0);
    else
      v_has_main := true;
      v_dur := v_dur + coalesce(r.duration_minutes, s.default_duration_minutes);
    end if;
    v_min := v_min + r.price_min * r.qty;
    v_max := v_max + coalesce(r.price_max, r.price_min) * r.qty;
    if r.price_type in ('from','range_plus') then v_open := true; end if;
    if r.group_key is not null then
      if r.group_key = any(v_groups) then raise exception 'ONE_SIZE_PER_GROUP'; end if;
      v_groups := v_groups || r.group_key;
    end if;
    if r.requires_group is not null then v_requires := v_requires || r.requires_group; end if;
    v_items := v_items || jsonb_build_object(
      'id', r.id, 'name', r.name, 'qty', r.qty, 'unit', r.unit,
      'price_type', r.price_type, 'price_min', r.price_min, 'price_max', r.price_max,
      'is_addon', r.is_addon);
  end loop;

  if v_count <> jsonb_array_length(p_items) then
    raise exception 'UNKNOWN_SERVICE';
  end if;
  if not (v_requires <@ v_groups) then
    raise exception 'ADDON_REQUIRES_SERVICE';
  end if;
  if not v_has_main then
    v_dur := v_dur + s.default_duration_minutes;
  end if;

  -- 4. Time window -------------------------------------------------------
  v_start_m := extract(hour from v_time)::int * 60 + extract(minute from v_time)::int;
  if v_time < h.open_time
     or v_start_m + v_dur > extract(hour from h.close_time)::int * 60 + extract(minute from h.close_time)::int
     or (v_start_m - (extract(hour from h.open_time)::int * 60 + extract(minute from h.open_time)::int)) % s.slot_interval_minutes <> 0 then
    raise exception 'INVALID_TIME';
  end if;

  v_start := (p_date + v_time) at time zone 'Africa/Accra';
  v_end   := v_start + make_interval(mins => v_dur);
  v_until := v_end + make_interval(mins => s.buffer_minutes);

  if v_start < now() + make_interval(hours => s.min_notice_hours) then
    raise exception 'TOO_SOON';
  end if;

  -- 5. Concurrency: serialise bookings for this date, then check overlap --
  perform pg_advisory_xact_lock(hashtext('phillis-touch-booking:' || p_date::text));
  perform public.expire_unpaid_bookings();

  if exists (
    select 1 from public.bookings b
    where public.booking_is_active(b)
      and tstzrange(b.starts_at, b.blocked_until, '[)') && tstzrange(v_start, v_until, '[)')
  ) then
    raise exception 'SLOT_TAKEN';
  end if;

  -- Light anti-spam: at most 3 upcoming active bookings per phone number.
  if (select count(*) from public.bookings b
      where b.customer_phone = v_phone and public.booking_is_active(b) and b.starts_at > now()) >= 3 then
    raise exception 'TOO_MANY_BOOKINGS';
  end if;

  -- 6. Customer record -----------------------------------------------------
  insert into public.customers (full_name, phone, email)
  values (trim(p_full_name), v_phone, nullif(trim(p_email), ''))
  on conflict (phone) do update
    set full_name = excluded.full_name,
        email     = coalesce(excluded.email, public.customers.email)
  returning id into v_customer;

  -- 7. Insert ---------------------------------------------------------------
  loop
    v_ref := 'PT-' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 6));
    exit when not exists (select 1 from public.bookings where reference = v_ref);
  end loop;

  -- Deposit: a % of the LOWEST estimate (never the maximum). The date is
  -- only confirmed once the studio marks the deposit as paid.
  v_deposit := round(v_min * s.deposit_percent / 100.0, 2);
  if v_deposit > 0 then
    v_status := 'pending';
    v_hold   := least(now() + make_interval(hours => s.deposit_hold_hours), v_start);
  else
    v_status := case when s.require_approval then 'pending' else 'confirmed' end;
  end if;
  v_image  := case when p_reference_image_path ~ '^uploads/[A-Za-z0-9._/-]{1,200}$'
                   then p_reference_image_path else null end;

  begin
    insert into public.bookings (
      reference, customer_id, customer_name, customer_phone, customer_email, items,
      appointment_date, start_time, starts_at, ends_at, blocked_until, duration_minutes,
      estimate_min, estimate_max, estimate_open, notes, reference_image_path, status,
      deposit_amount, deposit_status, hold_expires_at, visit_type, home_address, home_landmark)
    values (
      v_ref, v_customer, trim(p_full_name), v_phone, nullif(trim(p_email), ''), v_items,
      p_date, v_time, v_start, v_end, v_until, v_dur,
      v_min, v_max, v_open, nullif(trim(p_notes), ''), v_image, v_status,
      v_deposit, case when v_deposit > 0 then 'awaiting' else 'none' end, v_hold,
      coalesce(p_visit_type, 'studio'),
      case when p_visit_type = 'home' then trim(p_home_address) end,
      case when p_visit_type = 'home' then nullif(trim(p_home_landmark), '') end);
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return jsonb_build_object(
    'reference', v_ref, 'status', v_status,
    'starts_at', v_start, 'ends_at', v_end, 'duration_minutes', v_dur,
    'estimate_min', v_min, 'estimate_max', v_max, 'estimate_open', v_open,
    'deposit_amount', v_deposit, 'deposit_percent', s.deposit_percent, 'hold_expires_at', v_hold,
    'visit_type', coalesce(p_visit_type, 'studio'), 'items', v_items);
end $$;

revoke all on function public.create_booking(jsonb, date, text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.create_booking(jsonb, date, text, text, text, text, text, text, text, text, text) to anon, authenticated;
revoke all on function public.expire_unpaid_bookings() from public;
grant execute on function public.expire_unpaid_bookings() to authenticated;
revoke all on function public.get_busy_ranges(date, date) from public;
grant execute on function public.get_busy_ranges(date, date) to anon, authenticated;

-- ---------------------------------------------------------------------
-- STORAGE: optional reference images (private bucket)
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('booking-references', 'booking-references', false, 5242880,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;

drop policy if exists "public upload booking references" on storage.objects;
create policy "public upload booking references" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'booking-references' and (storage.foldername(name))[1] = 'uploads');

drop policy if exists "admins read booking references" on storage.objects;
create policy "admins read booking references" on storage.objects
  for select to authenticated
  using (bucket_id = 'booking-references' and public.is_admin());

-- ---------------------------------------------------------------------
-- SEED DATA — from the official Phillis Touch price list (GH₵)
-- ---------------------------------------------------------------------

insert into public.business_settings (id) values (1) on conflict (id) do nothing;

insert into public.availability (weekday, is_open)
select d, false from generate_series(0, 6) d
on conflict (weekday) do nothing;

insert into public.service_categories (id, name, is_addon, sort) values
  ('gel-acrylic', 'Gel & Acrylic', false, 1),
  ('pedi-mani',   'Pedicure & Manicure', false, 2),
  ('refills',     'Refills', false, 3),
  ('soak-off',    'Soak Off', false, 4),
  ('toes',        'Toes Polish Only', false, 5),
  ('nail-art',    'Nail Art & Finishing Touches', true, 6)
on conflict (id) do nothing;

insert into public.services
  (id, category_id, name, description, price_type, price_min, price_max, unit, group_key, group_name, requires_group, is_addon, sort) values
  ('gel-natural',        'gel-acrylic', 'Gel on natural nails', 'A glossy, long-wearing gel finish on your own nails.', 'range', 100, 150, null, null, null, null, false, 1),
  ('gel-tip',            'gel-acrylic', 'Gel on tip', 'Lightweight tip extensions finished in gel.', 'range', 250, 300, null, null, null, null, false, 2),
  ('acrylic-tip-sm',     'gel-acrylic', 'Acrylic on tip — S & M', 'Sculpted acrylic extensions, short to medium length.', 'fixed', 300, 300, null, 'acrylic-tip', 'Acrylic on tip', null, false, 3),
  ('acrylic-tip-lxl',    'gel-acrylic', 'Acrylic on tip — L & XL', 'Sculpted acrylic extensions, long to extra long.', 'fixed', 400, 400, null, 'acrylic-tip', 'Acrylic on tip', null, false, 4),
  ('acrylic-tip-xxl',    'gel-acrylic', 'Acrylic on tip — XXL & XXXL', 'Statement-length sculpted acrylic extensions.', 'range', 450, 500, null, 'acrylic-tip', 'Acrylic on tip', null, false, 5),
  ('acrylic-extra-size', 'gel-acrylic', 'Acrylic on tip — add any size', 'Add any size to your acrylic on tip set (+GH₵50).', 'fixed', 50, 50, null, null, null, 'acrylic-tip', true, 6),
  ('acrylic-natural',    'gel-acrylic', 'Acrylic on natural nails', 'An acrylic overlay to strengthen and shape your natural nails.', 'range', 250, 300, null, null, null, null, false, 7),
  ('ombre-set',          'gel-acrylic', 'Ombré set', 'A seamless, softly blended colour fade.', 'range', 350, 400, null, null, null, null, false, 8),
  ('pedicure-gel',       'pedi-mani',   'Pedicure with gel', 'A restorative pedicure finished with long-wearing gel.', 'range', 250, 300, null, null, null, null, false, 1),
  ('manicure-gel',       'pedi-mani',   'Manicure with gel', 'Shaping, cuticle care and a flawless gel finish.', 'range', 100, 150, null, null, null, null, false, 2),
  ('pedicure-no-polish', 'pedi-mani',   'Pedicure without polish', 'A full pedicure treatment, left naturally polish-free.', 'fixed', 300, 300, null, null, null, null, false, 3),
  ('refill-acrylic',     'refills',     'Acrylic refill', 'Rebalance and refresh your acrylic set.', 'range', 250, 300, null, null, null, null, false, 1),
  ('refill-gel',         'refills',     'Gel refill', 'Fill in new growth and renew your gel.', 'range', 150, 200, null, null, null, null, false, 2),
  ('soak-gel',           'soak-off',    'Gel soak off', 'Gentle, nail-friendly gel removal.', 'fixed', 50, 50, null, null, null, null, false, 1),
  ('soak-acrylic',       'soak-off',    'Acrylic soak off', 'Careful acrylic removal without damage.', 'fixed', 50, 50, null, null, null, null, false, 2),
  ('toes-gel',           'toes',        'Toes — gel polish', 'Gel polish for toes only.', 'fixed', 100, 100, null, null, null, null, false, 1),
  ('toes-french',        'toes',        'Toes — French tip', 'A classic French finish for toes.', 'fixed', 150, 150, null, null, null, null, false, 2),
  ('toes-normal',        'toes',        'Toes — normal polish', 'Regular polish for toes only.', 'fixed', 70, 70, null, null, null, null, false, 3),
  ('rhinestones',        'nail-art',    'Rhinestones set', 'Hand-placed crystals and rhinestone detailing.', 'range_plus', 20, 50, null, null, null, null, true, 1),
  ('chrome',             'nail-art',    'Nails chrome', 'Mirror-like chrome finish, priced per nail.', 'range', 5, 50, 'each', null, null, null, true, 2),
  ('cut-eye',            'nail-art',    'Nails with cut eye', 'Mesmerising cat-eye effect with depth and shimmer.', 'from', 50, null, null, null, null, null, true, 3),
  ('3d-art',             'nail-art',    '3-D art', 'Sculpted three-dimensional art, priced per nail.', 'from', 20, null, 'each', null, null, null, true, 4),
  ('french-tip',         'nail-art',    'French tip', 'Timeless French tips, crisp and refined.', 'fixed', 30, 30, null, null, null, null, true, 5)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- MAKE YOURSELF AN ADMIN (run after creating your login in
-- Authentication → Users → Add user). Replace the email:
--
--   insert into public.admin_users (user_id, role)
--   select id, 'owner' from auth.users where email = 'owner@example.com';
-- ---------------------------------------------------------------------
