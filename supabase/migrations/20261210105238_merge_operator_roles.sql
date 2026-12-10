-- The product now exposes two application roles: super_admin (operator) and referee.
-- Preserve existing operator accounts by moving legacy operator profiles to super_admin.
update public.profiles
set role = 'super_admin'
where role in ('operator', 'tournament_operator', 'organizer');
