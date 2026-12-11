-- Keep the schema required for generating and ordering group-stage fixtures.
alter table public.teams
  add column if not exists group_name text;

alter table public.matches
  add column if not exists category text,
  add column if not exists stage text,
  add column if not exists group_name text,
  add column if not exists scheduled_at timestamptz,
  add column if not exists assigned_referee_id uuid references public.profiles(id) on delete set null,
  add column if not exists court_order integer;

with missing_matches as (
  select id, court_id,
         row_number() over (
           partition by court_id
           order by scheduled_at nulls last, match_number nulls last, created_at, id
         )::integer as missing_position
  from public.matches
  where court_id is not null and court_order is null
), court_max as (
  select court_id, coalesce(max(court_order), 0) as max_position
  from public.matches
  where court_id is not null
  group by court_id
), ranked_matches as (
  select missing_matches.id, court_max.max_position + missing_matches.missing_position as queue_position
  from missing_matches
  join court_max using (court_id)
)
update public.matches m
set court_order = ranked_matches.queue_position
from ranked_matches
where m.id = ranked_matches.id;

update public.matches set court_order = 1 where court_order is null;
alter table public.matches alter column court_order set default 1;
alter table public.matches alter column court_order set not null;

create index if not exists matches_oop_category_group_idx
  on public.matches (tournament_id, category, group_name, court_id, court_order)
  where stage = 'group';

create index if not exists matches_oop_court_queue_idx
  on public.matches (tournament_id, court_id, court_order, scheduled_at)
  where status <> 'cancelled';
