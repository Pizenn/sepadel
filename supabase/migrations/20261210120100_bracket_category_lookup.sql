alter table public.matches
  add column if not exists bracket_category text;

create index if not exists matches_bracket_category_idx
  on public.matches (tournament_id, bracket_category, bracket_round_index)
  where bracket_round_index is not null;
