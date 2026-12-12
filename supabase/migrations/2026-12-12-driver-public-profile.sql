-- What a customer is allowed to see of the driver who is coming for him.
--
-- Two of the three pictures a driver uploads stop being private the moment he is
-- approved: his own photo and his tuk-tuk's photo are what the customer looks at
-- while he waits. The identity card stays in the private bucket and never moves.
--
-- They go to a small public bucket of their own rather than a signed URL, because
-- the customer's screen draws them on a map card that re-renders constantly and a
-- signed URL would have to be refreshed inside that loop. The public bucket holds
-- exactly two pictures per driver and nothing else, and only the driver's own
-- folder is writable by him.

insert into storage.buckets (id, name, public)
values ('driver-public', 'driver-public', true)
on conflict (id) do update set public = true;

alter table providers
  add column if not exists photo_path text,
  add column if not exists vehicle_photo_path text;

drop policy if exists driver_public_read on storage.objects;
create policy driver_public_read on storage.objects
  for select using (bucket_id = 'driver-public');

drop policy if exists driver_public_own_write on storage.objects;
create policy driver_public_own_write on storage.objects
  for insert to authenticated with check (
    bucket_id = 'driver-public'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists driver_public_own_update on storage.objects;
create policy driver_public_own_update on storage.objects
  for update to authenticated using (
    bucket_id = 'driver-public'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists driver_public_admin_all on storage.objects;
create policy driver_public_admin_all on storage.objects
  for all to authenticated using (bucket_id = 'driver-public' and public.is_admin())
  with check (bucket_id = 'driver-public' and public.is_admin());

-- The panel's fleet map reads driver_locations, and a map that only refreshes on
-- a timer is not a live map. One publication line is all that was missing: the
-- row per driver already exists, with his position, his heading and whether he
-- is on.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'driver_locations'
  ) then
    alter publication supabase_realtime add table driver_locations;
  end if;
end $$;
