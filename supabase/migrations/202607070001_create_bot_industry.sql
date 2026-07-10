create extension if not exists pgcrypto;

create table if not exists public.bots (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 64),
  username text not null unique check (username ~ '^[a-z0-9_]{4,32}bot$'),
  description text,
  avatar_url text,
  token text not null unique,
  webhook_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bot_commands (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots(id) on delete cascade,
  command text not null check (command ~ '^[a-z0-9_]{1,32}$'),
  description text,
  response text not null,
  created_at timestamptz not null default now(),
  unique (bot_id, command)
);

alter table public.bots enable row level security;
alter table public.bot_commands enable row level security;

create policy "Bot creators can manage own bots"
  on public.bots
  for all
  using (auth.uid() = creator_id)
  with check (auth.uid() = creator_id);

create policy "Bot commands follow bot ownership"
  on public.bot_commands
  for all
  using (
    exists (
      select 1 from public.bots
      where bots.id = bot_commands.bot_id
      and bots.creator_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.bots
      where bots.id = bot_commands.bot_id
      and bots.creator_id = auth.uid()
    )
  );

create index if not exists bots_creator_id_idx on public.bots(creator_id);
create index if not exists bots_username_idx on public.bots(username);
create index if not exists bot_commands_bot_id_idx on public.bot_commands(bot_id);
