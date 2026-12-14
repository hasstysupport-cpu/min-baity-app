-- A driver who is still bidding can speak in that ride's thread.
--
-- The chat policy only let in the rider and the driver the ride is assigned to,
-- so a driver who had named a price could not say a word until he won the ride:
-- his price sat under his name with the demo driver's line above it.
--
-- This is the narrow half: he can write on a ride where he holds an offer and
-- the ride is still an open request. Not on another driver's ride, not after
-- the ride leaves 'requested', and only as himself, as a driver.

drop policy if exists ride_messages_send_offer_driver on public.ride_messages;

create policy ride_messages_send_offer_driver on public.ride_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and sender_role = 'driver'
    and exists (
      select 1
        from public.ride_offers o
        join public.rides r on r.id = o.ride_id
        join public.providers p on p.id = o.driver_id
       where o.ride_id = ride_messages.ride_id
         and p.owner_id = auth.uid()
         and r.status = 'requested'
    )
  );
