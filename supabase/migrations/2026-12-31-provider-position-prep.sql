-- Where a shop is, and how long its kitchen takes.
--
-- The home screen draws a shop's card with the distance from the rider and the
-- time the food needs. Neither could be drawn honestly before this: providers
-- already has lat/lng (the column grant in 2026-12-12-rls-tighten.sql lists
-- them), but not one seeded shop row ever carried a point, and there was no
-- column at all for how long the kitchen takes.
--
-- Two things happen here, and both are needed for the card to read:
--   1. two columns for the kitchen's time, and the select grant widened to
--      include them (the note in 2026-12-12-rls-tighten.sql: a column added to
--      providers has to be added to that grant or the app cannot read it);
--   2. a position and a time for each demo restaurant row, so the distance on
--      the card is measured from a real place instead of a made-up number.
--
-- The demo restaurants are bot rows: their names, prices and ratings are demo
-- data, and so is the time their kitchen takes. Their POSITION is not invented:
-- every point below is a real OpenStreetMap place in Fuwwah, taken from
-- Nominatim (bounded to a 40 km box around the town, 2026-12-31), and the
-- street it stands on is written into address_text so anyone reading the row
-- later can see exactly what was used. `position_source` says where the point
-- came from and `verified` stays false, because a demo position is sourced, not
-- surveyed.

-- ---------------------------------------------------------------------------
-- 1. the kitchen's time
-- ---------------------------------------------------------------------------

alter table public.providers
  add column if not exists prep_minutes integer,
  add column if not exists prep_minutes_max integer;

-- A range of zero minutes, or a range that runs backwards, is not a kitchen
-- time. Guarded so a second run of this file does not fail on the constraint.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'providers_prep_minutes_check'
  ) then
    alter table public.providers
      add constraint providers_prep_minutes_check check (
        (prep_minutes is null or prep_minutes > 0)
        and (prep_minutes_max is null or prep_minutes_max > 0)
        and (prep_minutes is null or prep_minutes_max is null or prep_minutes_max >= prep_minutes)
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. the select grant, widened
--
-- This is the same column list as 2026-12-12-rls-tighten.sql, plus the two new
-- columns. It is restated in full because a column grant cannot be extended
-- piecemeal: the grant is revoked and re-issued as one list, and a list that
-- forgets a column silently takes that column away from the app. anon gets
-- nothing, exactly as before.
-- ---------------------------------------------------------------------------

revoke select on public.providers from authenticated, anon;

grant select (
  id, owner_id, type, name, bio, category_id, area_id, cover_url, status, rating,
  rating_count, delivery_fee, min_order, is_open, vehicle_type, subjects, stages,
  base_price, subscription_until, is_bot, created_at, updated_at, plan_id, lat,
  lng, coord_precision, source_url, source_name, confidence, verified,
  address_text, imported_at, business_status, status_evidence_date, status_note,
  verified_at, verified_by, position_source, position_set_by, position_set_at,
  full_name, bike_photo_path, selfie_path, id_photo_path, reject_reason,
  submitted_at, location_source, open_time, close_time, plate,
  terms_accepted_at, photo_path, vehicle_photo_path,
  prep_minutes, prep_minutes_max
) on public.providers to authenticated;

-- ---------------------------------------------------------------------------
-- 3. the demo restaurants, placed on real streets
--
-- Each point is a real OSM place inside Fuwwah (or the village the row already
-- names), not a coordinate someone typed to make a distance look nice. The
-- distances from the town centre come out as: كشري التحرير 439 م, مشويات
-- البركة 438 م, مأكولات الشرق 647 م, فول وطعمية الصفا 3.47 كم, عصائر الشفاء
-- 4.76 كم, which is the spread a town's shops actually have.
--
-- A row that has since been renamed, or a project where the demo was never
-- seeded, simply matches nothing: these are updates by name on bot rows, and a
-- statement that updates zero rows changes nothing.
-- ---------------------------------------------------------------------------

update public.providers set
  lat = 31.2011066, lng = 30.5498687,
  address_text = 'شارع التحرير، فوه، كفر الشيخ',
  position_source = 'osm-nominatim:highway=residential:شارع التحرير',
  position_set_at = now(),
  prep_minutes = 20, prep_minutes_max = 30
where name = 'كشري التحرير' and type = 'restaurant' and is_bot is true;

update public.providers set
  lat = 31.2016599, lng = 30.5513321,
  address_text = 'شارع سوق الديوان، فوه، كفر الشيخ',
  position_source = 'osm-nominatim:highway=residential:شارع سوق الديوان',
  position_set_at = now(),
  prep_minutes = 30, prep_minutes_max = 45
where name = 'مشويات البركة' and type = 'restaurant' and is_bot is true;

update public.providers set
  lat = 31.2104069, lng = 30.5511282,
  address_text = 'شارع ميدان المنشية، فوه، كفر الشيخ',
  position_source = 'osm-nominatim:highway=residential:شارع ميدان المنشية',
  position_set_at = now(),
  prep_minutes = 30, prep_minutes_max = 45
where name = 'مأكولات الشرق' and type = 'restaurant' and is_bot is true;

update public.providers set
  lat = 31.201389, lng = 30.585,
  address_text = 'قبريط، مركز فوه، كفر الشيخ',
  position_source = 'osm-nominatim:place=village:قبريط',
  position_set_at = now(),
  prep_minutes = 10, prep_minutes_max = 20
where name = 'فول وطعمية الصفا' and type = 'restaurant' and is_bot is true;

update public.providers set
  lat = 31.2305905, lng = 30.5888687,
  address_text = 'الفتوح، مركز فوه، كفر الشيخ',
  position_source = 'osm-nominatim:place=village:الفتوح',
  position_set_at = now(),
  prep_minutes = 10, prep_minutes_max = 15
where name = 'عصائر الشفاء' and type = 'restaurant' and is_bot is true;

-- A shop is only drawn with a distance when it has a point, so this index is
-- what the nearby list will read once a real shop signs up and sets one.
create index if not exists providers_position_idx
  on public.providers (lat, lng)
  where lat is not null and lng is not null;
