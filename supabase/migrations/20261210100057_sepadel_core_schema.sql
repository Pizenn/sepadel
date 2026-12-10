-- Core schema for Sepadel dev. Additive and safe to rerun on an existing dev DB.
create extension if not exists pgcrypto;
create schema if not exists private;

alter table public.profiles
  add column if not exists full_name text,
  add column if not exists email text,
  add column if not exists approval_status text not null default 'approved',
  add column if not exists created_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists must_change_password boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

do $profile_constraints$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_approval_status_check') then
    alter table public.profiles add constraint profiles_approval_status_check
      check (approval_status in ('pending', 'approved', 'rejected', 'suspended'));
  end if;
end;
$profile_constraints$;

create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  location text,
  start_date date,
  end_date date,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'live', 'completed', 'cancelled')),
  format text not null default 'knockout' check (format in ('knockout', 'group_knockout', 'americano', 'mexicano')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tournaments add column if not exists format text not null default 'knockout';
alter table public.tournaments add column if not exists updated_at timestamptz not null default now();

create table if not exists public.tournament_users (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('operator', 'tournament_operator', 'referee', 'organizer')),
  created_at timestamptz not null default now(),
  unique (tournament_id, user_id, role)
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  team_name text not null,
  category text,
  player_a_id uuid references public.players(id) on delete set null,
  player_b_id uuid references public.players(id) on delete set null,
  seed_number integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.courts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  court_number integer not null check (court_number > 0),
  court_name text,
  assigned_referee uuid references public.profiles(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, court_number)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  round_name text,
  match_number integer,
  status text not null default 'scheduled' check (status in ('pending', 'scheduled', 'live', 'paused', 'completed', 'cancelled')),
  court_id uuid references public.courts(id) on delete set null,
  team_a uuid references public.teams(id) on delete set null,
  team_b uuid references public.teams(id) on delete set null,
  winner_team text,
  scoring_mode text not null default 'golden_point' check (scoring_mode in ('golden_point', 'advantage')),
  sets_to_win smallint not null default 2 check (sets_to_win in (1, 2)),
  tiebreak_points smallint not null default 7 check (tiebreak_points in (7, 10)),
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (team_a is null or team_b is null or team_a <> team_b)
);
alter table public.matches add column if not exists team_a uuid references public.teams(id) on delete set null;
alter table public.matches add column if not exists team_b uuid references public.teams(id) on delete set null;
alter table public.matches add column if not exists scoring_mode text not null default 'golden_point';
alter table public.matches add column if not exists sets_to_win smallint not null default 2;
alter table public.matches add column if not exists tiebreak_points smallint not null default 7;
alter table public.matches add column if not exists started_at timestamptz;
alter table public.matches add column if not exists finished_at timestamptz;
alter table public.matches add column if not exists created_by uuid references public.profiles(id) on delete set null;
alter table public.matches add column if not exists updated_at timestamptz not null default now();

create table if not exists public.match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  sequence_number bigint not null,
  event_type text not null,
  point_winner_team text,
  payload jsonb not null default '{}'::jsonb,
  request_id uuid,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (match_id, sequence_number)
);
alter table public.match_events add column if not exists sequence_number bigint;
alter table public.match_events add column if not exists point_winner_team text;
alter table public.match_events add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.match_events add column if not exists request_id uuid;
alter table public.match_events add column if not exists created_by uuid references public.profiles(id) on delete set null;
create unique index if not exists match_events_match_sequence_unique on public.match_events(match_id, sequence_number) where sequence_number is not null;

create table if not exists public.event_branding (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.event_branding add column if not exists config jsonb not null default '{}'::jsonb;
alter table public.event_branding add column if not exists updated_by uuid references public.profiles(id) on delete set null;
alter table public.event_branding add column if not exists updated_at timestamptz not null default now();

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references public.tournaments(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists tournament_users_user_role_idx on public.tournament_users(user_id, role, tournament_id);
create index if not exists players_tournament_idx on public.players(tournament_id);
create index if not exists teams_tournament_idx on public.teams(tournament_id);
create index if not exists courts_referee_idx on public.courts(assigned_referee) where assigned_referee is not null;
create index if not exists matches_tournament_status_idx on public.matches(tournament_id, status, match_number);
create index if not exists matches_court_idx on public.matches(court_id, status);
create index if not exists match_events_tournament_created_idx on public.match_events(tournament_id, created_at desc);
create index if not exists audit_logs_tournament_created_idx on public.audit_logs(tournament_id, created_at desc);

create or replace function private.is_active_super_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'super_admin' and p.is_active and p.approval_status = 'approved') $$;

create or replace function private.can_manage_tournament(target_tournament_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_active_super_admin() or exists (
    select 1 from public.tournament_users tu join public.profiles p on p.id = tu.user_id
    where tu.tournament_id = target_tournament_id and tu.user_id = (select auth.uid())
      and tu.role in ('operator', 'tournament_operator') and p.is_active and p.approval_status = 'approved'
  )
$$;

create or replace function private.can_view_tournament(target_tournament_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_active_super_admin() or exists (
    select 1 from public.tournament_users tu join public.profiles p on p.id = tu.user_id
    where tu.tournament_id = target_tournament_id and tu.user_id = (select auth.uid())
      and p.is_active and p.approval_status = 'approved'
  )
$$;

create or replace function private.can_referee_match(target_match_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.matches m join public.courts c on c.id = m.court_id
      join public.profiles p on p.id = c.assigned_referee
    where m.id = target_match_id and c.is_active and c.assigned_referee = (select auth.uid())
      and p.role = 'referee' and p.is_active and p.approval_status = 'approved'
  )
$$;

create or replace function private.can_view_match(target_match_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.matches m where m.id = target_match_id and private.can_view_tournament(m.tournament_id))
    or private.can_referee_match(target_match_id)
$$;

revoke all on function private.is_active_super_admin() from public;
revoke all on function private.can_manage_tournament(uuid) from public;
revoke all on function private.can_view_tournament(uuid) from public;
revoke all on function private.can_referee_match(uuid) from public;
revoke all on function private.can_view_match(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.is_active_super_admin() to authenticated;
grant execute on function private.can_manage_tournament(uuid) to authenticated;
grant execute on function private.can_view_tournament(uuid) to authenticated;
grant execute on function private.can_referee_match(uuid) to authenticated;
grant execute on function private.can_view_match(uuid) to authenticated;

grant select, insert, update, delete on public.profiles, public.tournaments, public.tournament_users,
  public.players, public.teams, public.courts, public.matches, public.match_events,
  public.event_branding, public.audit_logs to authenticated;
grant usage, select on all sequences in schema public to authenticated;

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

drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.is_active_super_admin());

drop policy if exists tournaments_read_accessible on public.tournaments;
create policy tournaments_read_accessible on public.tournaments for select to authenticated
  using (private.can_view_tournament(id));
drop policy if exists tournaments_create_admin on public.tournaments;
create policy tournaments_create_admin on public.tournaments for insert to authenticated
  with check (private.is_active_super_admin() and created_by = (select auth.uid()));
drop policy if exists tournaments_update_managers on public.tournaments;
create policy tournaments_update_managers on public.tournaments for update to authenticated
  using (private.can_manage_tournament(id)) with check (private.can_manage_tournament(id));
drop policy if exists tournaments_delete_admin on public.tournaments;
create policy tournaments_delete_admin on public.tournaments for delete to authenticated
  using (private.is_active_super_admin());

drop policy if exists tournament_users_read_accessible on public.tournament_users;
create policy tournament_users_read_accessible on public.tournament_users for select to authenticated
  using (user_id = (select auth.uid()) or private.can_view_tournament(tournament_id));
drop policy if exists tournament_users_manage_tournament on public.tournament_users;
create policy tournament_users_manage_tournament on public.tournament_users for all to authenticated
  using (private.can_manage_tournament(tournament_id)) with check (private.can_manage_tournament(tournament_id));

drop policy if exists players_read_accessible on public.players;
create policy players_read_accessible on public.players for select to authenticated using (private.can_view_tournament(tournament_id));
drop policy if exists players_manage_tournament on public.players;
create policy players_manage_tournament on public.players for all to authenticated
  using (private.can_manage_tournament(tournament_id)) with check (private.can_manage_tournament(tournament_id));

drop policy if exists teams_read_accessible on public.teams;
create policy teams_read_accessible on public.teams for select to authenticated using (private.can_view_tournament(tournament_id));
drop policy if exists teams_manage_tournament on public.teams;
create policy teams_manage_tournament on public.teams for all to authenticated
  using (private.can_manage_tournament(tournament_id)) with check (private.can_manage_tournament(tournament_id));

drop policy if exists courts_read_accessible on public.courts;
create policy courts_read_accessible on public.courts for select to authenticated
  using (private.can_view_tournament(tournament_id) or assigned_referee = (select auth.uid()));
drop policy if exists courts_manage_tournament on public.courts;
create policy courts_manage_tournament on public.courts for all to authenticated
  using (private.can_manage_tournament(tournament_id)) with check (private.can_manage_tournament(tournament_id));

drop policy if exists matches_read_accessible on public.matches;
create policy matches_read_accessible on public.matches for select to authenticated
  using (private.can_view_tournament(tournament_id) or private.can_referee_match(id));
drop policy if exists matches_manage_tournament on public.matches;
create policy matches_manage_tournament on public.matches for all to authenticated
  using (private.can_manage_tournament(tournament_id)) with check (private.can_manage_tournament(tournament_id));
drop policy if exists matches_referee_update_assigned on public.matches;
create policy matches_referee_update_assigned on public.matches for update to authenticated
  using (private.can_referee_match(id)) with check (private.can_referee_match(id));

drop policy if exists match_events_read_accessible on public.match_events;
create policy match_events_read_accessible on public.match_events for select to authenticated
  using (private.can_view_match(match_id));
drop policy if exists match_events_write_accessible on public.match_events;
create policy match_events_write_accessible on public.match_events for all to authenticated
  using (private.can_manage_tournament(tournament_id) or private.can_referee_match(match_id))
  with check (private.can_manage_tournament(tournament_id) or private.can_referee_match(match_id));

drop policy if exists event_branding_read_accessible on public.event_branding;
create policy event_branding_read_accessible on public.event_branding for select to authenticated
  using (private.can_view_tournament(tournament_id));
drop policy if exists event_branding_manage_tournament on public.event_branding;
create policy event_branding_manage_tournament on public.event_branding for all to authenticated
  using (private.can_manage_tournament(tournament_id)) with check (private.can_manage_tournament(tournament_id));

drop policy if exists audit_logs_read_admin on public.audit_logs;
create policy audit_logs_read_admin on public.audit_logs for select to authenticated using (private.is_active_super_admin());
drop policy if exists audit_logs_insert_actor on public.audit_logs;
create policy audit_logs_insert_actor on public.audit_logs for insert to authenticated
  with check (actor_id = (select auth.uid()) and (tournament_id is null or private.can_view_tournament(tournament_id)));

-- The dev project already contains its seeded Auth identity/profile. Normalize it here;
-- never create, replace, or reset an Auth password in a database migration.
update public.profiles p
set full_name = coalesce(nullif(p.full_name, ''), nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), 'Super Admin'),
    email = u.email,
    is_active = true,
    approval_status = 'approved',
    approved_at = coalesce(p.approved_at, now())
from auth.users u
where u.id = p.id and p.role = 'super_admin';
