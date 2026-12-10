-- Moments and the reviewed index. Additive: no existing table or column changes.
-- A moment's two entries (the on-video QR and the description link) are
-- ordinary placements whose destination is {kind: "moment", ...}; their
-- codes follow the same never-reused rule as every placement code.

create table public.moments (
  id uuid primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  -- What the creator edits. Scans never read this.
  draft jsonb not null,
  -- The snapshot scans read (also stored in KV under m:{id}). Null until the first publish.
  published jsonb,
  published_version integer not null default 0,
  -- Set once the scan store holds that version; null means "publish again".
  published_hash text,
  published_at timestamptz,
  video_placement_id uuid not null references public.placements(id),
  video_code text not null,
  description_placement_id uuid not null references public.placements(id),
  description_code text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index moments_campaign on public.moments(campaign_id, created_at);
create index moments_account on public.moments(account_id);

create table public.moment_publications (
  id bigint generated always as identity primary key,
  moment_id uuid not null references public.moments(id) on delete cascade,
  version integer not null,
  snapshot jsonb not null,
  published_by uuid,
  published_at timestamptz not null default now(),
  unique (moment_id, version)
);

-- One reviewed fact: this exact item at this exact place, with its evidence.
-- Only approved rows are ever copied into a published moment.
create table public.index_entries (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (length(subject) between 1 and 80),
  aliases text[] not null default '{}',
  -- A supported market id, or null for an answer that is the same everywhere.
  market text,
  result jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  account_id uuid references public.accounts(id) on delete set null,
  submitted_by uuid,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create index index_entries_status on public.index_entries(status, created_at);
create index index_entries_account on public.index_entries(account_id);

-- People who may approve index entries. Managed by hand; no app path writes it.
create table public.platform_reviewers (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);

alter table public.moments enable row level security;
alter table public.moment_publications enable row level security;
alter table public.index_entries enable row level security;
alter table public.platform_reviewers enable row level security;

-- One publish: the version moves only from the expected one, and the
-- snapshot and its history row change together.
create function public.record_moment_publication(p_moment_id uuid, p_expected_version integer, p_snapshot jsonb, p_by uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.moments
    set published = p_snapshot, published_version = p_expected_version + 1, published_hash = null, published_at = now()
    where id = p_moment_id and published_version = p_expected_version;
  if not found then raise exception 'version_conflict'; end if;
  insert into public.moment_publications(moment_id, version, snapshot, published_by)
    values (p_moment_id, p_expected_version + 1, p_snapshot, p_by);
end $$;

revoke all on function public.record_moment_publication(uuid, integer, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.record_moment_publication(uuid, integer, jsonb, uuid) to service_role;
