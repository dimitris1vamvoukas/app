-- Customer flow: idempotent uploads, per-room detection state, customer edits tracking.

alter table public.photos add column client_id uuid;
create unique index photos_quote_client_idx on public.photos(quote_id, client_id) where client_id is not null;

alter table public.rooms add column detection_status text not null default 'idle'
  check (detection_status in ('idle', 'pending', 'running', 'done', 'failed'));
alter table public.rooms add column detection_error text;
alter table public.rooms add column detected_at timestamptz;
-- Bumped whenever photos change; detection records which version it analysed.
alter table public.rooms add column photos_version integer not null default 0;
alter table public.rooms add column detected_version integer;

alter table public.items add column ai_quantity integer;
alter table public.items add column customer_edited boolean not null default false;
alter table public.items add column photo_ids uuid[] not null default '{}';

-- Narrow what the customer (anon) context may change: no detection state, no AI fields, no company_id.
revoke update on public.rooms from anon;
grant update (name, position) on public.rooms to anon;
revoke update on public.items from anon;
grant update (quantity, staying, label, volume_key, customer_edited, notes) on public.items to anon;
revoke update on public.photos from anon;
revoke update on public.audio_notes from anon;
-- Customers may only add items as 'customer'.
drop policy items_customer_write on public.items;
create policy items_customer_write on public.items for insert to anon
  with check (app.customer_quote_open(quote_id) and source = 'customer');

-- Detection details per room: warnings, verification changes, model cost/latency.
alter table public.rooms add column detection_meta jsonb;
