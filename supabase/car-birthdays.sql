-- Run once in the Supabase SQL editor (after project-cars.sql).
-- Project car extras: a cover photo, and a share link for the car on its own
-- (/car/<share_id>), separate from sharing the parts list.
alter table wishlists add column if not exists car_photo text check (length(car_photo) <= 500);
alter table wishlists add column if not exists car_shared boolean not null default false;

-- Cover photos. Anyone can view them (they appear on shared car pages);
-- signed-in customers can only add, replace or delete files in their own folder
-- (car-photos/<their user id>/…). The site shrinks photos before uploading.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('car-photos', 'car-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "car photos: owners upload" on storage.objects;
create policy "car photos: owners upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'car-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "car photos: owners replace" on storage.objects;
create policy "car photos: owners replace" on storage.objects for update to authenticated
  using (bucket_id = 'car-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "car photos: owners delete" on storage.objects;
create policy "car photos: owners delete" on storage.objects for delete to authenticated
  using (bucket_id = 'car-photos' and (storage.foldername(name))[1] = auth.uid()::text);
