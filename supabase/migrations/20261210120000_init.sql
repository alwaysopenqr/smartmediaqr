-- SmartMediaQR: accounts, campaigns, placements, destinations.
-- The app Worker is the only client: it uses the service role and checks
-- membership in code. Row level security is on with no policies, so the
-- anon and authenticated keys can read and write nothing directly.

create extension if not exists pgcrypto;

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  kind text not null default 'advertiser' check (kind in ('advertiser', 'agency')),
  -- Agency -> client workspaces (Phase 5): a client account names its agency.
  parent_account_id uuid references public.accounts(id) on delete set null,
  -- Last step of the fallback chain: where a placement with no destination goes.
  default_destination jsonb,
  created_at timestamptz not null default now()
);

create table public.account_members (
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);
create index account_members_user on public.account_members(user_id);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(name) between 1 and 160),
  -- Middle step of the fallback chain: the campaign's evergreen destination.
  evergreen_destination jsonb,
  created_at timestamptz not null default now()
);
create index campaigns_account on public.campaigns(account_id, created_at desc);

create table public.placements (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(name) between 1 and 160),
  media text not null check (media in ('tv', 'print', 'ooh', 'other')),
  -- Media-specific facts (station, daypart, publication, issue, lat/lng, dates).
  details jsonb not null default '{}'::jsonb,
  -- The short code printed in the QR. Never reused, never changed.
  code text not null unique check (code ~ '^[A-Za-z0-9]{4,12}$'),
  -- First step of the fallback chain. Null means "use the campaign's".
  destination jsonb,
  -- Bumped on every publish; the scan Worker logs it with each scan.
  published_version integer not null default 0,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index placements_campaign on public.placements(campaign_id, created_at);
create index placements_account on public.placements(account_id);

-- Every destination change, for the record and for scheduled switches later.
create table public.publications (
  id bigint generated always as identity primary key,
  placement_id uuid not null references public.placements(id) on delete cascade,
  version integer not null,
  source text not null check (source in ('placement', 'campaign', 'account', 'none')),
  destination jsonb,
  published_by uuid,
  published_at timestamptz not null default now()
);
create index publications_placement on public.publications(placement_id, version desc);

alter table public.accounts enable row level security;
alter table public.account_members enable row level security;
alter table public.campaigns enable row level security;
alter table public.placements enable row level security;
alter table public.publications enable row level security;

-- First sign-in: one account per user, even when two requests race.
create function public.create_account_with_owner(p_name text, p_user_id uuid)
returns public.accounts language plpgsql security definer set search_path = public as $$
declare a public.accounts;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select acc.* into a from public.accounts acc
    join public.account_members m on m.account_id = acc.id
    where m.user_id = p_user_id order by m.created_at limit 1;
  if found then return a; end if;
  insert into public.accounts(name) values (p_name) returning * into a;
  insert into public.account_members(account_id, user_id, role) values (a.id, p_user_id, 'owner');
  return a;
end $$;

-- One publish: the placement's version and its history row change together.
create function public.record_publication(p_placement_id uuid, p_version integer, p_source text, p_destination jsonb, p_by uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.placements set published_version = p_version, published_at = now() where id = p_placement_id;
  if not found then raise exception 'placement % not found', p_placement_id; end if;
  insert into public.publications(placement_id, version, source, destination, published_by)
    values (p_placement_id, p_version, p_source, p_destination, p_by);
end $$;

revoke all on function public.create_account_with_owner(text, uuid) from public, anon, authenticated;
revoke all on function public.record_publication(uuid, integer, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.create_account_with_owner(text, uuid) to service_role;
grant execute on function public.record_publication(uuid, integer, text, jsonb, uuid) to service_role;
