-- A driver can change his own price on a ride he is still bidding on.
--
-- The offer row is an upsert keyed on (ride_id, driver_id): insert-or-update.
-- Insert was allowed and update was not, so once a row existed — written by the
-- demo driver or by anything else — the driver's own number was dropped and the
-- row kept the older one. A rider then saw a price under a driver's name that
-- the driver never named.
--
-- This adds the missing half, as narrow as the insert already is: the row must
-- be his own provider's, and the ride must still be an open request. The check
-- runs on the new row too, so a row cannot be handed to another driver or moved
-- to a ride he is not bidding on.

drop policy if exists ride_offers_update_driver on public.ride_offers;

create policy ride_offers_update_driver on public.ride_offers
  for update to authenticated
  using (
    exists (
      select 1 from public.providers p
       where p.id = ride_offers.driver_id and p.owner_id = auth.uid()
    )
    and exists (
      select 1 from public.rides r
       where r.id = ride_offers.ride_id and r.status = 'requested'
    )
  )
  with check (
    exists (
      select 1 from public.providers p
       where p.id = ride_offers.driver_id and p.owner_id = auth.uid()
    )
    and exists (
      select 1 from public.rides r
       where r.id = ride_offers.ride_id and r.status = 'requested'
    )
  );
