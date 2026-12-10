-- A read-only link to one campaign's results, for a client or colleague without an account.
-- One link per campaign. Turning it off deletes the row, so the old address stops working at once.
create table public.report_links (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_id uuid not null unique references public.campaigns(id) on delete cascade,
  -- Random, 32 characters. It grants reading this campaign's totals and nothing else.
  token text not null unique check (length(token) between 24 and 64),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index report_links_account on public.report_links(account_id);

-- Service role only, like every other table: no policies.
alter table public.report_links enable row level security;
revoke all on public.report_links from anon, authenticated;
