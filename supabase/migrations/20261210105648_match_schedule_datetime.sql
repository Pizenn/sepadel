alter table public.matches add column if not exists scheduled_at timestamptz;
create index if not exists matches_tournament_schedule_idx
  on public.matches (tournament_id, scheduled_at, court_id);
