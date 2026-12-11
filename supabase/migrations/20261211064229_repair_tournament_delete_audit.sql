-- Keep audit history without blocking deletion of its owning tournament.
-- The original tournament ID remains in the JSON detail when the nullable
-- relational reference can no longer point at a tournament row.
create or replace function private.audit_tournament_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  old_row jsonb;
  new_row jsonb;
  tournament_key uuid;
  audit_tournament_key uuid;
  row_id text;
  action_key text;
  changed_keys jsonb;
begin
  if tg_op <> 'INSERT' then
    old_row := to_jsonb(old) - array['email', 'phone'];
  end if;
  if tg_op <> 'DELETE' then
    new_row := to_jsonb(new) - array['email', 'phone'];
  end if;

  if tg_op = 'UPDATE' and old_row = new_row then
    return new;
  end if;

  tournament_key := coalesce(
    nullif(coalesce(new_row, old_row) ->> 'tournament_id', '')::uuid,
    case when tg_table_name = 'tournaments'
      then nullif(coalesce(new_row, old_row) ->> 'id', '')::uuid
      else null
    end
  );
  audit_tournament_key := tournament_key;

  -- Cascaded child deletes can run after the parent row has disappeared.
  -- Store NULL in the FK column but retain the original ID in audit detail.
  if audit_tournament_key is not null and not exists (
    select 1 from public.tournaments t where t.id = audit_tournament_key
  ) then
    audit_tournament_key := null;
  end if;

  row_id := coalesce(new_row ->> 'id', old_row ->> 'id');
  action_key := upper(tg_table_name) || '_' || tg_op;

  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(key, true), '{}'::jsonb)
      into changed_keys
      from (
        select coalesce(n.key, o.key) as key
        from jsonb_each(coalesce(new_row, '{}'::jsonb)) n
        full join jsonb_each(coalesce(old_row, '{}'::jsonb)) o using (key)
        where n.value is distinct from o.value
      ) changed;
  else
    changed_keys := '{}'::jsonb;
  end if;

  insert into public.audit_logs (tournament_id, actor_id, action, detail)
  values (
    audit_tournament_key,
    (select auth.uid()),
    action_key,
    jsonb_build_object(
      'table', tg_table_name,
      'operation', tg_op,
      'record_id', row_id,
      'tournament_id', tournament_key,
      'changed_keys', changed_keys,
      'before', old_row,
      'after', new_row
    )
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

revoke all on function private.audit_tournament_row_change() from public;
