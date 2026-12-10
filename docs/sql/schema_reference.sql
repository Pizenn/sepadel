-- Legacy schema reference. The ordered, executable source of truth is now
-- supabase/migrations/20261210100057_sepadel_core_schema.sql and
-- supabase/migrations/20261210100100_sepadel_live_operations.sql.
-- Do not run this reference file as a replacement migration.

create extension if not exists "pgcrypto";

-- 1. User profiles & app roles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin', 'operator', 'tournament_operator', 'referee', 'organizer')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Tournaments
create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  location text,
  start_date date,
  end_date date,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'live', 'completed', 'cancelled')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 3. Tournament role assignments / memberships
create table if not exists public.tournament_users (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('operator', 'tournament_operator', 'referee', 'organizer')),
  created_at timestamptz not null default now(),
  unique (tournament_id, user_id, role)
);

-- 4. Players
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  full_name text not null,
  created_at timestamptz not null default now()
);

-- 5. Teams
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  team_name text not null,
  category text,
  created_at timestamptz not null default now()
);

-- 6. Courts
create table if not exists public.courts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  court_number integer not null,
  court_name text,
  assigned_referee uuid references public.profiles(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tournament_id, court_number)
);

-- 7. Matches
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  round_name text,
  match_number integer,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'completed', 'cancelled')),
  court_id uuid references public.courts(id) on delete set null,
  winner_team text,
  created_at timestamptz not null default now()
);

-- 8. Match Events (point-by-point / scoring history)
create table if not exists public.match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 9. Event Branding (Branding Studio persistence)
create table if not exists public.event_branding (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 10. Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references public.tournaments(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS on all tables
alter table public.profiles enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_users enable row level security;
alter table public.players enable row level security;
alter table public.teams enable row level security;
alter table public.courts enable row level security;
alter table public.matches enable row level security;
alter table public.match_events enable row level security;
alter table public.event_branding enable row level security;
alter table public.audit_logs enable row level security;
