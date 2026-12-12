-- An invitation to join one workspace as an editor or a viewer. The owner sends the link themselves;
-- nothing is emailed. A link works once, for seven days, and the owner can take it back at any time.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  -- Random, 32 characters. It grants joining this workspace in this role, once.
  token text not null unique check (length(token) between 24 and 64),
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Set together when someone joins. The email is kept so the owner can see who joined and remove them.
  accepted_by uuid,
  accepted_email text check (accepted_email is null or length(accepted_email) <= 320),
  accepted_at timestamptz
);
create index invitations_account on public.invitations(account_id);

-- Service role only, like every other table: no policies.
alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated;
