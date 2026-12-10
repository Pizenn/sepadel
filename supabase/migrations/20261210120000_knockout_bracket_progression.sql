-- Add explicit progression metadata for generated knockout brackets.
alter table public.matches
  add column if not exists bracket_round_index smallint,
  add column if not exists bracket_slot_index smallint,
  add column if not exists next_match_side text,
  add column if not exists placeholder_a text,
  add column if not exists placeholder_b text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.matches'::regclass
      and conname = 'matches_next_match_side_check'
  ) then
    alter table public.matches
      add constraint matches_next_match_side_check
      check (next_match_side is null or next_match_side in ('A', 'B'));
  end if;
end $$;

create index if not exists matches_bracket_tournament_round_slot_idx
  on public.matches (tournament_id, bracket_round_index, bracket_slot_index)
  where bracket_round_index is not null;
