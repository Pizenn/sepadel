create or replace function private.sync_knockout_advancement_internal(
  p_source_match_id uuid,
  p_winner_team_id uuid default null,
  p_retract_team_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  source_match public.matches%rowtype;
  target_side text;
  target_match_id uuid;
begin
  select * into source_match from public.matches where id = p_source_match_id;
  if not found then raise exception 'Source match not found'; end if;

  if not (
    private.can_manage_tournament(source_match.tournament_id)
    or private.can_referee_match(source_match.id)
  ) then
    raise exception 'Not authorized to advance this match';
  end if;

  target_match_id := source_match.next_match_id;
  target_side := source_match.next_match_side;
  if target_match_id is null or target_side is null then return; end if;

  if p_winner_team_id is not null then
    if source_match.status <> 'completed'
      or (p_winner_team_id is distinct from source_match.team_a
          and p_winner_team_id is distinct from source_match.team_b) then
      raise exception 'Winner must be a participant in the completed source match';
    end if;

    if target_side = 'A' then
      update public.matches set team_a = p_winner_team_id, placeholder_a = null
      where id = target_match_id and tournament_id = source_match.tournament_id
        and status = 'scheduled' and team_a is null;
    else
      update public.matches set team_b = p_winner_team_id, placeholder_b = null
      where id = target_match_id and tournament_id = source_match.tournament_id
        and status = 'scheduled' and team_b is null;
    end if;
  elsif p_retract_team_id is not null then
    if p_retract_team_id is distinct from source_match.team_a
      and p_retract_team_id is distinct from source_match.team_b then
      raise exception 'Retracted team must have participated in the source match';
    end if;

    if target_side = 'A' then
      update public.matches
      set team_a = null, placeholder_a = 'Winner Match #' || coalesce(source_match.match_number::text, '')
      where id = target_match_id and tournament_id = source_match.tournament_id
        and status = 'scheduled' and team_a = p_retract_team_id;
    else
      update public.matches
      set team_b = null, placeholder_b = 'Winner Match #' || coalesce(source_match.match_number::text, '')
      where id = target_match_id and tournament_id = source_match.tournament_id
        and status = 'scheduled' and team_b = p_retract_team_id;
    end if;
  end if;
end;
$$;

revoke all on function private.sync_knockout_advancement_internal(uuid, uuid, uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.sync_knockout_advancement_internal(uuid, uuid, uuid) to authenticated;

create or replace function public.sync_knockout_advancement(
  p_source_match_id uuid,
  p_winner_team_id uuid default null,
  p_retract_team_id uuid default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.sync_knockout_advancement_internal(p_source_match_id, p_winner_team_id, p_retract_team_id);
$$;

revoke all on function public.sync_knockout_advancement(uuid, uuid, uuid) from public, anon;
grant execute on function public.sync_knockout_advancement(uuid, uuid, uuid) to authenticated;
