-- Winners restored from completed feeder matches may already have cleared both
-- placeholders. Schedule every unresolved later-round knockout match still
-- missing its court/time, not only rows that still have placeholder labels.
with eligible_courts as (
  select c.id, c.tournament_id,
    row_number() over (partition by c.tournament_id order by c.court_number, c.id) as court_position,
    count(*) over (partition by c.tournament_id) as court_count
  from public.courts as c
  join public.profiles as referee
    on referee.id = c.assigned_referee
   and referee.role = 'referee'
   and referee.is_active = true
   and referee.approval_status = 'approved'
  where c.is_active = true
), pending_matches as (
  select target.id, target.tournament_id,
    coalesce(max(feeder.scheduled_at), now()) + interval '90 minutes' as first_slot,
    row_number() over (
      partition by target.tournament_id
      order by target.bracket_category nulls first, target.bracket_round_index, target.match_number, target.id
    ) as slot_number
  from public.matches as target
  left join public.matches as feeder on feeder.next_match_id = target.id
  where target.status = 'scheduled'
    and target.bracket_round_index > 0
    and target.court_id is null
    and target.scheduled_at is null
  group by target.id, target.tournament_id, target.bracket_category, target.bracket_round_index, target.match_number
), assignments as (
  select pending.id, court.id as court_id,
    pending.first_slot
      + floor((pending.slot_number - 1)::numeric / court.court_count) * interval '90 minutes' as scheduled_at
  from pending_matches as pending
  join eligible_courts as court
    on court.tournament_id = pending.tournament_id
   and court.court_position = ((pending.slot_number - 1) % court.court_count) + 1
)
update public.matches as target
set court_id = assignments.court_id,
    scheduled_at = assignments.scheduled_at
from assignments
where target.id = assignments.id;
