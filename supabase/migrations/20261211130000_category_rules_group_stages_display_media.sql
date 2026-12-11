-- Category-specific scoring, group stage metadata and MP4 branding support.
-- Additive and safe to apply more than once.

alter table public.matches
  add column if not exists category text,
  add column if not exists stage text,
  add column if not exists group_name text;
alter table public.teams add column if not exists group_name text;

update public.matches m
set category = coalesce(m.category, m.bracket_category,
      (select team.category from public.teams team where team.id = m.team_a),
      (select team.category from public.teams team where team.id = m.team_b)),
    stage = coalesce(m.stage, case
      when lower(coalesce(m.round_name, '')) like '%final%' and lower(coalesce(m.round_name, '')) not like '%semi%' then 'final'
      when lower(coalesce(m.round_name, '')) like '%semi%' then 'semifinal'
      when lower(coalesce(m.round_name, '')) like '%quarter%' then 'quarterfinal'
      when lower(coalesce(m.round_name, '')) like '%round of 16%' then 'round_of_16'
      when lower(coalesce(m.round_name, '')) like '%group%' then 'group'
      else null
    end)
where m.category is null or m.stage is null;

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.matches'::regclass and conname = 'matches_stage_check') then
    alter table public.matches add constraint matches_stage_check
      check (stage is null or stage in ('group', 'round_of_16', 'quarterfinal', 'semifinal', 'final', 'third_place'));
  end if;
end;
$constraints$;

create index if not exists matches_group_standings_idx
  on public.matches (tournament_id, category, group_name, status, match_number)
  where stage = 'group';
create index if not exists matches_category_stage_idx
  on public.matches (tournament_id, category, stage, bracket_round_index, bracket_slot_index);
create index if not exists teams_category_group_idx
  on public.teams (tournament_id, category, group_name, seed_number);

-- Match rows are already included in supabase_realtime by the live-operations migration.
-- Update the existing branding bucket in-place so `.mp4` assets remain private to their
-- tournament folder for writes while public display can read the published URL.
update storage.buckets
set file_size_limit = 104857600,
    allowed_mime_types = array[
      'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'video/mp4',
      'font/woff2', 'font/woff', 'font/ttf', 'font/otf', 'application/octet-stream'
    ]
where id = 'event-branding';
