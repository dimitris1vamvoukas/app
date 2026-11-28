-- Core schema. Runs on Supabase Postgres and on PGlite (after db/local/shim.sql).

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- Claims helpers -------------------------------------------------------------
-- Customer (no account) requests carry a server-minted claim {"role":"anon","quote_id":...}
create or replace function app.current_quote_id() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'quote_id', '')::uuid
$$;

-- Tables ---------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  logo_path text,
  plan text not null default 'trial' check (plan in ('trial', 'basic', 'pro', 'enterprise', 'none')),
  trial_ends_at timestamptz not null default (now() + interval '14 days'),
  subscription_status text not null default 'trialing',
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  unique (company_id, user_id)
);
create index members_user_idx on public.members(user_id);

create table public.settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  hourly_rate_cents integer not null default 15000 check (hourly_rate_cents between 0 and 10000000),
  fixed_fee_cents integer not null default 15000 check (fixed_fee_cents between 0 and 10000000),
  extra_man_hourly_cents integer not null default 5500 check (extra_man_hourly_cents between 0 and 10000000),
  sms_template text not null default 'Hi {customer_name}, {company_name} here. Please add photos of each room so we can give you an accurate quote: {link}',
  contact_email text,
  contact_phone text,
  notify_email text,
  notify_phone text,
  updated_at timestamptz not null default now()
);

create table public.volume_table (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,64}$'),
  label text not null check (char_length(label) between 1 and 80),
  category text not null default 'general',
  volume_m3 numeric(6, 3) not null check (volume_m3 >= 0 and volume_m3 <= 50),
  variance numeric(4, 3) not null default 0.15 check (variance >= 0 and variance <= 1),
  extra_minutes integer not null default 0 check (extra_minutes between 0 and 600),
  unique (company_id, key)
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  reference text not null,
  status text not null default 'awaiting_customer' check (status in (
    'awaiting_customer', 'analysing', 'pending_review', 'approved', 'sent', 'accepted', 'rejected', 'expired')),
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_phone text not null,
  customer_email text,
  token_hash text not null unique,
  token_expires_at timestamptz not null,
  origin jsonb,
  destination jsonb,
  move_date date,
  origin_access jsonb,
  destination_access jsonb,
  special_items jsonb not null default '[]',
  boxes_estimate integer check (boxes_estimate between 0 and 2000),
  customer_step text not null default 'welcome',
  privacy_accepted_at timestamptz,
  submitted_at timestamptz,
  analysis jsonb,
  estimate jsonb,
  final jsonb,
  pdf_path text,
  approved_at timestamptz,
  sent_at timestamptz,
  responded_at timestamptz,
  response_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, reference)
);
create index quotes_company_status_idx on public.quotes(company_id, status, created_at desc);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index rooms_quote_idx on public.rooms(quote_id);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  storage_path text not null unique,
  content_type text not null,
  bytes integer not null check (bytes > 0),
  width integer,
  height integer,
  blur_score double precision,
  phash text,
  status text not null default 'uploaded' check (status in ('uploaded', 'ok', 'blurry', 'duplicate', 'deleted')),
  uploaded_at timestamptz not null default now()
);
create index photos_quote_idx on public.photos(quote_id);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  volume_key text,
  label text not null check (char_length(label) between 1 and 80),
  quantity integer not null check (quantity between 0 and 500),
  confidence numeric(4, 3) check (confidence between 0 and 1),
  source text not null check (source in ('ai', 'customer', 'company', 'audio')),
  staying boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);
create index items_quote_idx on public.items(quote_id);

create table public.audio_notes (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  storage_path text not null unique,
  content_type text not null,
  bytes integer not null check (bytes > 0),
  duration_seconds numeric(6, 2) check (duration_seconds between 0 and 125),
  transcript text,
  created_at timestamptz not null default now()
);

create table public.usage (
  company_id uuid not null references public.companies(id) on delete cascade,
  week_start date not null,
  quotes_count integer not null default 0,
  primary key (company_id, week_start)
);

-- Membership helper (security definer so policies don't recurse on members) ---
create or replace function app.is_member(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.company_id = target and m.user_id = auth.uid())
$$;
revoke all on function app.is_member(uuid) from public;
grant execute on function app.is_member(uuid) to anon, authenticated, service_role;
grant execute on function app.current_quote_id() to anon, authenticated, service_role;

-- RLS ------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.members enable row level security;
alter table public.settings enable row level security;
alter table public.volume_table enable row level security;
alter table public.quotes enable row level security;
alter table public.rooms enable row level security;
alter table public.photos enable row level security;
alter table public.items enable row level security;
alter table public.audio_notes enable row level security;
alter table public.usage enable row level security;

-- Company staff: full access to their own company's rows only.
create policy companies_member_select on public.companies for select to authenticated using (app.is_member(id));
create policy companies_member_update on public.companies for update to authenticated
  using (app.is_member(id)) with check (app.is_member(id));

create policy members_select on public.members for select to authenticated
  using (user_id = auth.uid() or app.is_member(company_id));

create policy settings_member on public.settings for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy volume_member on public.volume_table for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy quotes_member on public.quotes for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy rooms_member on public.rooms for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy photos_member on public.photos for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy items_member on public.items for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy audio_member on public.audio_notes for all to authenticated
  using (app.is_member(company_id)) with check (app.is_member(company_id));
create policy usage_member_select on public.usage for select to authenticated using (app.is_member(company_id));

-- Customers (anon + server-minted quote_id claim): only their own quote, only while it is open.
create or replace function app.customer_quote_open(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select target = app.current_quote_id() and exists (
    select 1 from public.quotes q
    where q.id = target and q.status = 'awaiting_customer' and q.token_expires_at > now())
$$;
revoke all on function app.customer_quote_open(uuid) from public;
grant execute on function app.customer_quote_open(uuid) to anon, authenticated, service_role;

create policy quotes_customer_select on public.quotes for select to anon using (id = app.current_quote_id());
create policy quotes_customer_update on public.quotes for update to anon
  using (app.customer_quote_open(id))
  with check (id = app.current_quote_id() and status = 'awaiting_customer');
create policy companies_customer_select on public.companies for select to anon
  using (id = (select q.company_id from public.quotes q where q.id = app.current_quote_id()));
create policy rooms_customer_select on public.rooms for select to anon using (quote_id = app.current_quote_id());
create policy rooms_customer_write on public.rooms for insert to anon with check (app.customer_quote_open(quote_id));
create policy rooms_customer_update on public.rooms for update to anon
  using (app.customer_quote_open(quote_id)) with check (app.customer_quote_open(quote_id));
create policy rooms_customer_delete on public.rooms for delete to anon using (app.customer_quote_open(quote_id));
create policy photos_customer_select on public.photos for select to anon using (quote_id = app.current_quote_id());
create policy photos_customer_write on public.photos for insert to anon with check (app.customer_quote_open(quote_id));
create policy photos_customer_update on public.photos for update to anon
  using (app.customer_quote_open(quote_id)) with check (app.customer_quote_open(quote_id));
create policy photos_customer_delete on public.photos for delete to anon using (app.customer_quote_open(quote_id));
create policy items_customer_select on public.items for select to anon using (quote_id = app.current_quote_id());
create policy items_customer_write on public.items for insert to anon with check (app.customer_quote_open(quote_id));
create policy items_customer_update on public.items for update to anon
  using (app.customer_quote_open(quote_id)) with check (app.customer_quote_open(quote_id));
create policy items_customer_delete on public.items for delete to anon using (app.customer_quote_open(quote_id));
create policy audio_customer_select on public.audio_notes for select to anon using (quote_id = app.current_quote_id());
create policy audio_customer_write on public.audio_notes for insert to anon with check (app.customer_quote_open(quote_id));
create policy audio_customer_update on public.audio_notes for update to anon
  using (app.customer_quote_open(quote_id)) with check (app.customer_quote_open(quote_id));
create policy audio_customer_delete on public.audio_notes for delete to anon using (app.customer_quote_open(quote_id));
create policy volume_customer_select on public.volume_table for select to anon
  using (company_id = (select q.company_id from public.quotes q where q.id = app.current_quote_id()));

-- Grants (Supabase grants these by default; explicit for PGlite and clarity) --
grant usage on schema public to anon, authenticated, service_role;
grant select, update on public.companies to authenticated;
grant select on public.members to authenticated;
grant select, insert, update, delete on public.settings, public.volume_table, public.quotes, public.rooms,
  public.photos, public.items, public.audio_notes to authenticated;
grant select on public.usage to authenticated;
grant select on public.quotes to anon;
grant update (origin, destination, move_date, origin_access, destination_access, special_items, boxes_estimate,
  customer_step, privacy_accepted_at, customer_email) on public.quotes to anon;
grant select on public.companies, public.volume_table to anon;
grant select, insert, update, delete on public.rooms, public.photos, public.items, public.audio_notes to anon;
grant all on all tables in schema public to service_role;

-- Child rows always inherit company_id from their quote (prevents cross-tenant injection) --
create or replace function app.inherit_company_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select q.company_id into new.company_id from public.quotes q where q.id = new.quote_id;
  if new.company_id is null then raise exception 'quote not found'; end if;
  return new;
end $$;

create trigger rooms_company before insert or update on public.rooms
  for each row execute function app.inherit_company_id();
create trigger photos_company before insert or update on public.photos
  for each row execute function app.inherit_company_id();
create trigger items_company before insert or update on public.items
  for each row execute function app.inherit_company_id();
create trigger audio_company before insert or update on public.audio_notes
  for each row execute function app.inherit_company_id();

-- Items/photos must belong to a room of the same quote --
create or replace function app.check_room_quote() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.rooms r where r.id = new.room_id and r.quote_id = new.quote_id) then
    raise exception 'room does not belong to quote';
  end if;
  return new;
end $$;
create trigger photos_room_check before insert or update on public.photos
  for each row execute function app.check_room_quote();
create trigger items_room_check before insert or update on public.items
  for each row execute function app.check_room_quote();
