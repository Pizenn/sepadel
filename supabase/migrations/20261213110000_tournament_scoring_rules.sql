-- Tournament operators can configure scoring rules per category and round.
-- Scores remain stored on matches.score_state so referee and public displays
-- use the same saved rule snapshot for each fixture.
create table if not exists public.tournament_scoring_rules (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  category text not null,
  stage text not null check (stage in ('group', 'round_of_16', 'quarterfinal', 'semifinal', 'final', 'third_place')),
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (tournament_id, category, stage)
);

create index if not exists tournament_scoring_rules_lookup_idx
  on public.tournament_scoring_rules (tournament_id, category, stage);

alter table public.matches drop constraint if exists matches_scoring_mode_check;
alter table public.matches add constraint matches_scoring_mode_check
  check (scoring_mode in ('golden_point', 'advantage', 'first_to_points'));

alter table public.tournament_scoring_rules enable row level security;
grant select, insert, update, delete on public.tournament_scoring_rules to authenticated;

drop policy if exists tournament_scoring_rules_read_accessible on public.tournament_scoring_rules;
create policy tournament_scoring_rules_read_accessible on public.tournament_scoring_rules for select to authenticated
  using (private.can_view_tournament(tournament_id));

drop policy if exists tournament_scoring_rules_manage_tournament on public.tournament_scoring_rules;
create policy tournament_scoring_rules_manage_tournament on public.tournament_scoring_rules for all to authenticated
  using (private.can_manage_tournament(tournament_id))
  with check (private.can_manage_tournament(tournament_id));
