-- Billing: processed Stripe events (idempotency) and overage counting.
create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
-- No policies: only the server (system context) reads or writes this table.

alter table public.usage add column overage_count integer not null default 0;
alter table public.usage add column overage_reported integer not null default 0;
