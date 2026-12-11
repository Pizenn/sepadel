alter table public.matches
  add column if not exists referee_id_at_start uuid references public.profiles(id) on delete set null,
  add column if not exists referee_name_at_start text;

-- Preserve the referee who actually started historical matches where the audit trail
-- records the scheduled -> live transition. Do not infer from today's court assignment.
with first_live_transition as (
  select distinct on (a.detail -> 'after' ->> 'id')
    (a.detail -> 'after' ->> 'id')::uuid as match_id,
    a.actor_id,
    p.full_name
  from public.audit_logs a
  join public.profiles p on p.id = a.actor_id and p.role = 'referee'
  where a.action = 'MATCHES_UPDATE'
    and a.detail ->> 'table' = 'matches'
    and a.detail -> 'before' ->> 'status' = 'scheduled'
    and a.detail -> 'after' ->> 'status' = 'live'
    and (a.detail -> 'after' ->> 'id') is not null
  order by a.detail -> 'after' ->> 'id', a.created_at asc
)
update public.matches m
set referee_id_at_start = transition.actor_id,
    referee_name_at_start = coalesce(nullif(transition.full_name, ''), 'Wasit')
from first_live_transition transition
where m.id = transition.match_id
  and m.referee_name_at_start is null;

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
    select c.assigned_referee, p.full_name
      into assigned_referee_id, assigned_referee_name
    from public.courts c
    left join public.profiles p on p.id = c.assigned_referee
    where c.id = new.court_id
      and c.tournament_id = new.tournament_id;

    new.referee_id_at_start := assigned_referee_id;
    new.referee_name_at_start := coalesce(nullif(assigned_referee_name, ''), 'Belum ditetapkan');
  end if;

  return new;
end;
$$;

revoke all on function private.snapshot_match_referee_at_start() from public;

drop trigger if exists matches_snapshot_referee_at_start on public.matches;
create trigger matches_snapshot_referee_at_start
  before update of status on public.matches
  for each row
  execute function private.snapshot_match_referee_at_start();
