-- API tokens for approved apps and editor integrations. Additive.
-- Only a hash of each token is stored.

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  token_hash text not null unique,
  scopes text[] not null check (scopes <@ array['moments:read', 'moments:write', 'moments:publish']),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_tokens_account on public.api_tokens(account_id);

-- One row per token per minute.
create table public.api_token_usage (
  token_id uuid not null references public.api_tokens(id) on delete cascade,
  minute text not null,
  count integer not null default 0,
  primary key (token_id, minute)
);

-- The first answer to a request sent with an Idempotency-Key, returned on a retry.
create table public.api_idempotency (
  token_id uuid not null references public.api_tokens(id) on delete cascade,
  key text not null,
  fingerprint text not null,
  status integer not null,
  body jsonb not null,
  created_at timestamptz not null default now(),
  primary key (token_id, key)
);

alter table public.api_tokens enable row level security;
alter table public.api_token_usage enable row level security;
alter table public.api_idempotency enable row level security;

create function public.hit_api_token(p_token_id uuid, p_minute text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.api_token_usage(token_id, minute, count) values (p_token_id, p_minute, 1)
    on conflict (token_id, minute) do update set count = public.api_token_usage.count + 1
    returning count into n;
  update public.api_tokens set last_used_at = now() where id = p_token_id;
  -- Old minutes are of no use.
  delete from public.api_token_usage where token_id = p_token_id and minute < p_minute;
  return n;
end $$;

revoke all on function public.hit_api_token(uuid, text) from public, anon, authenticated;
grant execute on function public.hit_api_token(uuid, text) to service_role;
