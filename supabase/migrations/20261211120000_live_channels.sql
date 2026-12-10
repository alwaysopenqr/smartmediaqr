-- One live channel per campaign: what is on screen during a live production.
-- The overlay URL carries read_key (read-only). write_key is sent only by the
-- app Worker, as a bearer token, and is never returned to a browser.
create table public.live_channels (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_id uuid not null unique references public.campaigns(id) on delete cascade,
  read_key text not null unique check (read_key ~ '^[0-9a-f]{32}$'),
  write_key text not null check (length(write_key) between 32 and 128),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index live_channels_account on public.live_channels(account_id);

-- Service role only, like every other table: no policies.
alter table public.live_channels enable row level security;
revoke all on public.live_channels from anon, authenticated;
