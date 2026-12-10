-- TV airing log: when a spot ran on which station, uploaded by the advertiser
-- or agency. Compared with per-minute request counts on the results screen.
create table public.airings (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  station text not null check (length(station) between 1 and 60),
  aired_at timestamptz not null,
  spot_seconds integer check (spot_seconds between 5 and 300),
  -- The time zone the log was written in, for showing local times and dayparts.
  zone text not null check (length(zone) between 3 and 40),
  created_by uuid,
  created_at timestamptz not null default now()
);
-- The same airing uploaded twice is one row.
create unique index airings_once on public.airings (campaign_id, lower(station), aired_at);
create index airings_account on public.airings(account_id);

-- Service role only, like every other table: no policies.
alter table public.airings enable row level security;
revoke all on public.airings from anon, authenticated;
