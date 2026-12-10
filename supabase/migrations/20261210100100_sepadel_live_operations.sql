-- Live-operation additions for the Sepadel schema.
-- This migration is intentionally additive; it does not rewrite existing matches.

alter table public.tournaments
  add column if not exists format text not null default 'knockout'
    check (format in ('knockout', 'group_knockout', 'americano', 'mexicano'));

alter table public.matches
  add column if not exists score_state jsonb not null default
    '{"sets":[],"currentSetGames":{"a":0,"b":0},"currentGamePoints":{"a":0,"b":0},"isTieBreak":false,"serving":"A","scoringMode":"golden_point","setsToWin":2,"winner":null,"winReason":null,"history":[]}'::jsonb,
  add column if not exists state_version bigint not null default 0,
  add column if not exists warmup_started_at timestamptz,
  add column if not exists warmup_ends_at timestamptz,
  add column if not exists timer_paused_at timestamptz,
  add column if not exists timer_accumulated_ms bigint not null default 0,
  add column if not exists next_match_id uuid references public.matches(id) on delete set null,
  add column if not exists bracket_slot smallint;

alter table public.match_events
  add column if not exists payload jsonb not null default '{}'::jsonb,
  add column if not exists request_id uuid;

alter table public.event_branding
  add column if not exists config jsonb not null default '{}'::jsonb;

create unique index if not exists match_events_match_sequence_unique
  on public.match_events (match_id, sequence_number);

create table if not exists public.match_sessions (
  match_id uuid primary key references public.matches(id) on delete cascade,
  referee_id uuid not null references public.profiles(id) on delete cascade,
  acquired_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  override_by uuid references public.profiles(id) on delete set null
);

create index if not exists match_sessions_referee_idx
  on public.match_sessions (referee_id, heartbeat_at desc);

alter table public.match_sessions enable row level security;

drop policy if exists match_sessions_select_assigned on public.match_sessions;
create policy match_sessions_select_assigned on public.match_sessions
  for select to authenticated
  using (private.can_view_match(match_id));

drop policy if exists match_sessions_manage_assigned on public.match_sessions;
create policy match_sessions_manage_assigned on public.match_sessions
  for all to authenticated
  using (
    private.can_manage_tournament((select m.tournament_id from public.matches m where m.id = match_id))
    or private.can_referee_match(match_id)
  )
  with check (
    private.can_manage_tournament((select m.tournament_id from public.matches m where m.id = match_id))
    or (referee_id = (select auth.uid()) and private.can_referee_match(match_id))
  );

create table if not exists public.videotron_layouts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  screen_key text not null default 'main',
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (tournament_id, screen_key)
);

alter table public.videotron_layouts enable row level security;

drop policy if exists videotron_layouts_select_assigned on public.videotron_layouts;
create policy videotron_layouts_select_assigned on public.videotron_layouts
  for select to authenticated
  using (private.can_view_tournament(tournament_id));

drop policy if exists videotron_layouts_manage_assigned on public.videotron_layouts;
create policy videotron_layouts_manage_assigned on public.videotron_layouts
  for all to authenticated
  using (private.can_manage_tournament(tournament_id))
  with check (private.can_manage_tournament(tournament_id));

-- The public display can read only active court/match presentation fields.
-- It never exposes user/profile or audit data and bypasses RLS only inside this fixed query.
create or replace function public.get_live_display_payload(p_tournament_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'tournament', jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status),
    'courts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'court_number', c.court_number,
        'court_name', c.court_name,
        'match', case when m.id is null then null else jsonb_build_object(
          'id', m.id,
          'round_name', m.round_name,
          'match_number', m.match_number,
          'status', m.status,
          'team_a', jsonb_build_object('id', ta.id, 'name', ta.team_name),
          'team_b', jsonb_build_object('id', tb.id, 'name', tb.team_name),
          'winner_team', m.winner_team,
          'score_state', m.score_state,
          'started_at', m.started_at,
          'finished_at', m.finished_at
        ) end
      ) order by c.court_number)
      from public.courts c
      left join lateral (
        select mm.* from public.matches mm
        where mm.court_id = c.id and mm.tournament_id = c.tournament_id
          and mm.status in ('pending', 'scheduled', 'live', 'paused')
        order by case mm.status when 'live' then 0 when 'paused' then 1 else 2 end,
          mm.match_number nulls last
        limit 1
      ) m on true
      left join public.teams ta on ta.id = m.team_a
      left join public.teams tb on tb.id = m.team_b
      where c.tournament_id = t.id and c.is_active = true
    ), '[]'::jsonb)
  )
  from public.tournaments t
  where t.id = p_tournament_id;
$function$;

revoke all on function public.get_live_display_payload(uuid) from public;
grant execute on function public.get_live_display_payload(uuid) to anon, authenticated;

create or replace function public.get_live_tournaments()
returns table (id uuid, name text, status text)
language sql
stable
security definer
set search_path = ''
as $function$
  select t.id, t.name, t.status
  from public.tournaments t
  where t.status in ('live', 'scheduled')
  order by case t.status when 'live' then 0 else 1 end, t.start_date nulls last, t.name;
$function$;

revoke all on function public.get_live_tournaments() from public;
grant execute on function public.get_live_tournaments() to anon, authenticated;

create or replace function public.get_tournament_referee_directory(p_tournament_id uuid)
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $function$
  select p.id, p.full_name
  from public.profiles p
  where private.can_manage_tournament(p_tournament_id)
    and p.role = 'referee'
    and p.is_active = true
    and p.approval_status = 'approved'
    and not exists (
      select 1 from public.tournament_users tu
      where tu.tournament_id = p_tournament_id
        and tu.user_id = p.id
        and tu.role = 'referee'
    )
  order by p.full_name, p.id;
$function$;

revoke all on function public.get_tournament_referee_directory(uuid) from public;
grant execute on function public.get_tournament_referee_directory(uuid) to authenticated;

drop policy if exists sepadel_public_display_broadcast_read on realtime.messages;
create policy sepadel_public_display_broadcast_read on realtime.messages
  for select to anon, authenticated
  using (
    extension = 'broadcast'
    and realtime.topic() like 'tournament:%'
  );

create or replace function private.broadcast_tournament_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_tournament_id uuid;
begin
  target_tournament_id := coalesce(new.tournament_id, old.tournament_id);
  if target_tournament_id is not null then
    perform realtime.send(
      jsonb_build_object('tournament_id', target_tournament_id),
      'changed',
      'tournament:' || target_tournament_id::text,
      false
    );
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

revoke all on function private.broadcast_tournament_refresh() from public;

do $broadcast_triggers$
declare
  table_name text;
begin
  foreach table_name in array array[
    'matches', 'courts', 'teams', 'players', 'event_branding', 'videotron_layouts'
  ] loop
    execute format('drop trigger if exists sepadel_broadcast_refresh on public.%I', table_name);
    execute format(
      'create trigger sepadel_broadcast_refresh after insert or update or delete on public.%I for each row execute function private.broadcast_tournament_refresh()',
      table_name
    );
  end loop;
end;
$broadcast_triggers$;

do $publication$
declare
  table_name text;
begin
  foreach table_name in array array[
    'matches', 'courts', 'teams', 'players', 'match_events',
    'event_branding', 'videotron_layouts'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$publication$;
