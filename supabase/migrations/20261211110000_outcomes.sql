-- Confirmed outcomes reported by an authorised partner. Additive.
-- Sandbox only for now: every row is test data, never billed or paid out.

alter table public.api_tokens drop constraint api_tokens_scopes_check;
alter table public.api_tokens add constraint api_tokens_scopes_check
  check (scopes <@ array['moments:read', 'moments:write', 'moments:publish', 'outcomes:write']);

create table public.outcomes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  moment_id uuid not null references public.moments(id) on delete cascade,
  -- The partner's own id for the order, redemption or booking.
  external_id text not null check (length(external_id) between 3 and 80),
  kind text not null check (kind in ('order', 'redemption', 'booking')),
  status text not null check (status in ('confirmed', 'cancelled', 'refunded')),
  entry text check (entry in ('video', 'description')),
  market text,
  amount_cents integer check (amount_cents >= 0),
  currency text,
  sandbox boolean not null default true,
  occurred_at timestamptz not null,
  reported_by_token uuid references public.api_tokens(id) on delete set null,
  created_at timestamptz not null default now(),
  -- One confirmed row and one of each reversal per partner id: a repeat stores nothing.
  unique (account_id, external_id, status)
);
create index outcomes_moment on public.outcomes(moment_id, created_at);

alter table public.outcomes enable row level security;
