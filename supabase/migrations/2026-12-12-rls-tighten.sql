-- Tightening what a signed-in app user can read straight from PostgREST.
--
-- The app talks to PostgREST with the public anon key, so every rule that
-- protects data must live in RLS, not in the screens. Three policies today are
-- wider than the app they serve, and one of them is a privilege escalation.
--
-- NOT APPLIED. This ships together with the app changes listed at the bottom of
-- this file, because two of the app's queries select a column that stops being
-- readable here.

begin;

-- ---------------------------------------------------------------------------
-- 1. rides: an open request was readable by every signed-in user
--
-- rides_select_driver is `status = 'requested' OR the caller owns the driver
-- row`. The first half has no relation to the caller at all, so any customer
-- (or any pending driver, or a suspended one) could read every open request in
-- full: customer_id, drop_text, the drop coordinates and the offered price.
--
-- What the app needs: the driver's request list (getOpenRides) is exactly
-- status = 'requested'. That belongs to an approved driver, and to nobody else.
-- The customer keeps his own rides through rides_select_customer, untouched.
-- ---------------------------------------------------------------------------

drop policy if exists rides_select_driver on public.rides;

create policy rides_select_driver on public.rides
  for select to authenticated
  using (
    exists (
      select 1 from public.providers p
      where p.id = rides.driver_id and p.owner_id = auth.uid()
    )
  );

create policy rides_select_open_to_approved_drivers on public.rides
  for select to authenticated
  using (
    status = 'requested'
    and exists (
      select 1 from public.providers p
      where p.owner_id = auth.uid()
        and p.type = 'driver'
        and p.status = 'approved'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. driver_locations: every driver's live position was readable by everyone
--
-- driver_locations_select_all is `true` for authenticated. That exposes the
-- whole fleet's position, including drivers who are offline, and it is not what
-- the app asks for.
--
-- What the app needs, and who needs it:
--   * a driver, his own row: the driver screen and putDriverLocation. (The
--     write policy driver_locations_write_own already covers writes.)
--   * a customer, the online approved drivers near him: the home map and the
--     request screen (getNearbyDrivers) draw only rows with is_online = true,
--     and the join keeps the provider's name, vehicle and status.
--   * a customer, the driver of his own ride: the tracking map calls
--     getDriverLocation(driver_id) and must keep working after the driver goes
--     offline mid-ride, so this clause does not require is_online.
-- ---------------------------------------------------------------------------

drop policy if exists driver_locations_select_all on public.driver_locations;

create policy driver_locations_select_scoped on public.driver_locations
  for select to authenticated
  using (
    is_admin()
    or exists (
      select 1 from public.providers p
      where p.id = driver_locations.driver_id and p.owner_id = auth.uid()
    )
    or (
      is_online = true
      and exists (
        select 1 from public.providers p
        where p.id = driver_locations.driver_id
          and p.type = 'driver'
          and p.status = 'approved'
      )
    )
    or exists (
      select 1 from public.rides r
      where r.driver_id = driver_locations.driver_id
        and r.customer_id = auth.uid()
        and r.status in ('accepted', 'arriving', 'started', 'completed')
    )
  );

-- ---------------------------------------------------------------------------
-- 3. providers: every approved driver row carried his phone number
--
-- providers_select_approved is row-level and correct for browsing: the app's
-- provider list, the driver page and the offers list all read approved rows.
-- The leak is a column, so the fix is a column grant, not a row rule: a
-- table-level SELECT grant cannot be narrowed one column at a time, so it is
-- revoked and re-granted without `phone`.
--
-- NOTE for later columns: any column added to providers from now on needs to be
-- added to this grant, or the app cannot read it.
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
  terms_accepted_at, photo_path, vehicle_photo_path
) on public.providers to authenticated;

-- The one way to read a number now, and only where the relationship earns it:
-- your own row, an admin, a shop's public business contact, or the driver of a
-- ride you are the customer on. Everything else returns null.
create or replace function public.provider_phone(p_provider_id uuid)
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_phone text;
  v_owner uuid;
  v_type text;
begin
  select p.phone, p.owner_id, p.type
    into v_phone, v_owner, v_type
  from public.providers p
  where p.id = p_provider_id;

  if not found then
    return null;
  end if;

  if public.is_admin()
     or coalesce(auth.role(), '') = 'service_role'
     or v_owner = auth.uid() then
    return v_phone;
  end if;

  -- A shop, restaurant, craftsman or teacher is a business contact the app
  -- already prints on its own page.
  if v_type is distinct from 'driver' then
    return v_phone;
  end if;

  if exists (
    select 1 from public.rides r
    where r.driver_id = p_provider_id
      and r.customer_id = auth.uid()
      and r.status in ('accepted', 'arriving', 'started', 'completed')
  ) then
    return v_phone;
  end if;

  return null;
end;
$function$;

revoke all on function public.provider_phone(uuid) from public, anon;
grant execute on function public.provider_phone(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. profiles: a user could make himself an admin
--
-- This is the worst one and it is not a read. profiles_update_own lets a user
-- update his own row, the table grant covers every column, and nothing guards
-- `role`. One PATCH with the anon key and his own token turns any customer into
-- is_admin() = true, which unlocks the admin RLS on profiles, providers, rides
-- and admin_audit, and the panel's login gate as well.
--
-- The app needs exactly one self-service role change: a customer becoming a
-- driver at registration (app/(auth)/register.js sets role = 'driver' on his own
-- row). Everything else is an admin decision.
-- ---------------------------------------------------------------------------

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    if new.role is null then
      new.role := 'customer';
    end if;
    if new.role <> 'customer'
       and not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
      new.role := 'customer';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role then
    if public.is_admin() or coalesce(auth.role(), '') = 'service_role' then
      return new;
    end if;

    if old.id = auth.uid() and old.role = 'customer' and new.role = 'driver' then
      return new;
    end if;

    raise exception 'role can only be changed by an admin' using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
  before insert or update on public.profiles
  for each row execute function public.protect_profile_role();

commit;

-- ---------------------------------------------------------------------------
-- App changes that must land with this, or these screens break:
--
-- 1. lib/api.js getDriverProfile: drop `phone` from the select, then call
--    supabase.rpc('provider_phone', { p_provider_id: driverId }) for the card.
-- 2. lib/api.js getProvider: same, for the shop page's number.
-- 3. lib/api.js getMyProvider and getMyDriverProvider: drop `phone`, call the
--    same rpc; the owner always gets his own number back.
-- 4. lib/api.js updateMyProvider: `.select()` with no columns asks for every
--    column, including phone, and will fail. Name the columns instead.
-- 5. app/(auth)/register.js: unchanged, customer -> driver is still allowed.
--
-- Not touched here, worth a decision later: providers.selfie_path,
-- id_photo_path and bike_photo_path stay readable to any authenticated user.
-- They are paths into the private `identity` bucket, so they grant no access on
-- their own; narrowing them needs a look at which screens read them.
-- ---------------------------------------------------------------------------
