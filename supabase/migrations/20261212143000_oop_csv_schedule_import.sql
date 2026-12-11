-- Supports idempotent import of an official Order of Play CSV.
alter table public.matches
  add column if not exists external_match_id text,
  add column if not exists schedule_note text;

create unique index if not exists matches_tournament_external_match_unique
  on public.matches (tournament_id, external_match_id)
  where external_match_id is not null;

create index if not exists matches_tournament_group_court_order_idx
  on public.matches (tournament_id, category, group_name, court_id, court_order)
  where stage = 'group';
