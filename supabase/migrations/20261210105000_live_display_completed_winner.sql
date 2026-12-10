-- Keep the latest finished match on its court so its winner remains visible
-- until another match on that court becomes live.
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
          and mm.status in ('pending', 'scheduled', 'live', 'paused', 'completed')
        order by case mm.status
            when 'live' then 0
            when 'paused' then 1
            when 'completed' then 2
            else 3
          end,
          mm.finished_at desc nulls last,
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
