-- Persistent media for Event Branding and public videotron output.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-branding',
  'event-branding',
  true,
  12582912,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'font/woff2', 'font/woff', 'font/ttf', 'font/otf', 'application/octet-stream']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists event_branding_storage_public_read on storage.objects;
create policy event_branding_storage_public_read on storage.objects
  for select to public using (bucket_id = 'event-branding');

drop policy if exists event_branding_storage_insert_admin on storage.objects;
create policy event_branding_storage_insert_admin on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'event-branding'
    and private.can_manage_tournament(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists event_branding_storage_update_admin on storage.objects;
create policy event_branding_storage_update_admin on storage.objects
  for update to authenticated
  using (
    bucket_id = 'event-branding'
    and private.can_manage_tournament(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'event-branding'
    and private.can_manage_tournament(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists event_branding_storage_delete_admin on storage.objects;
create policy event_branding_storage_delete_admin on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'event-branding'
    and private.can_manage_tournament(((storage.foldername(name))[1])::uuid)
  );

grant select on public.event_branding to anon;
drop policy if exists event_branding_public_display_read on public.event_branding;
create policy event_branding_public_display_read on public.event_branding
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.tournaments t
      where t.id = event_branding.tournament_id
        and t.status in ('scheduled', 'live', 'completed')
    )
  );
