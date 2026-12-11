-- Allow an official and a queue position to be assigned to each match.
-- Existing court assignments remain the fallback for older matches.

alter table public.matches
  add column if not exists assigned_referee_id uuid references public.profiles(id) on delete set null,
  add column if not exists court_order integer;

with ranked_matches as (
  select id,
         row_number() over (
           partition by court_id
           order by scheduled_at nulls last, match_number nulls last, created_at, id
         )::integer as queue_position
  from public.matches
  where court_id is not null
)
update public.matches m
set court_order = ranked_matches.queue_position
from ranked_matches
where m.id = ranked_matches.id
  and m.court_order is null;

update public.matches set court_order = 1 where court_order is null;
alter table public.matches alter column court_order set default 1;
alter table public.matches alter column court_order set not null;

create index if not exists matches_court_queue_idx
  on public.matches (tournament_id, court_id, court_order, scheduled_at, match_number);
create index if not exists matches_referee_assignment_idx
  on public.matches (assigned_referee_id, status)
  where assigned_referee_id is not null;

create or replace function private.can_referee_match(target_match_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    join public.courts c on c.id = m.court_id and c.tournament_id = m.tournament_id
    join public.profiles p on p.id = coalesce(m.assigned_referee_id, c.assigned_referee)
    join public.tournament_users tu
      on tu.tournament_id = m.tournament_id
     and tu.user_id = p.id
     and tu.role = 'referee'
    where m.id = target_match_id
      and c.is_active
      and coalesce(m.assigned_referee_id, c.assigned_referee) = (select auth.uid())
      and p.role = 'referee'
      and p.is_active
      and p.approval_status = 'approved'
  )
$$;

create or replace function private.snapshot_match_referee_at_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned_referee_id uuid;
  assigned_referee_name text;
begin
  if old.status = 'scheduled'
    and new.status = 'live'
    and new.referee_name_at_start is null then
    select coalesce(new.assigned_referee_id, c.assigned_referee), p.full_name
      into assigned_referee_id, assigned_referee_name
    from public.courts c
    left join public.profiles p on p.id = coalesce(new.assigned_referee_id, c.assigned_referee)
    where c.id = new.court_id
      and c.tournament_id = new.tournament_id;

    new.referee_id_at_start := assigned_referee_id;
    new.referee_name_at_start := coalesce(nullif(assigned_referee_name, ''), 'Belum ditetapkan');
  end if;

  return new;
end;
$$;
