-- What people send through a lead-form landing page: a name and how to reach them.
-- This is the first table that holds visitors' personal details, so it is kept small:
-- no IP address, no device, no location, and rows are deleted after 90 days.
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  placement_id uuid not null references public.placements(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  phone text check (phone is null or length(phone) <= 20),
  email text check (email is null or length(email) <= 200),
  message text check (message is null or length(message) <= 500),
  created_at timestamptz not null default now()
);
create index leads_placement on public.leads(placement_id, created_at desc);
create index leads_created on public.leads(created_at);

-- Service role only, like every other table: no policies.
alter table public.leads enable row level security;
revoke all on public.leads from anon, authenticated;
