-- Least-privilege grants for the roles Supabase exposes through its REST API (anon / authenticated).
-- Supabase grants ALL on new public tables to these roles by default, so we reset and grant only what the app
-- needs. RLS still applies on top of these grants.

revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- Migration bookkeeping and Stripe events are server-only.
alter table public.schema_migrations enable row level security;

-- Company members (authenticated) -------------------------------------------------------------------------
grant select on public.companies, public.members, public.usage to authenticated;
-- Plan, trial and Stripe columns are only changed by the server (webhooks), never by members directly.
grant update (name, logo_path) on public.companies to authenticated;
grant select, insert, update, delete on public.settings, public.volume_table, public.quotes, public.rooms,
  public.photos, public.items, public.audio_notes to authenticated;

-- Customers (anon + server-minted quote claim) ------------------------------------------------------------
grant select (id, name, logo_path) on public.companies to anon;
grant select on public.quotes, public.volume_table, public.rooms, public.photos, public.items,
  public.audio_notes to anon;
grant update (origin, destination, move_date, origin_access, destination_access, special_items, boxes_estimate,
  customer_step, privacy_accepted_at, customer_email) on public.quotes to anon;
grant insert, delete on public.rooms, public.photos, public.items, public.audio_notes to anon;
grant update (name, position) on public.rooms to anon;
grant update (quantity, staying, label, volume_key, customer_edited, notes) on public.items to anon;
