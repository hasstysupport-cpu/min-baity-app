-- The same narrow condition on reading, because writing into a thread he cannot
-- read is useless: the driver's chat screen loads the thread before it shows it,
-- and the row he just wrote comes back through RETURNING. Without this he could
-- post and never see the answer.
--
-- Scope is the one condition: a ride where he holds an offer and the ride is
-- still an open request. Not another driver's ride, not after it leaves
-- 'requested'.

drop policy if exists ride_messages_read_offer_driver on public.ride_messages;

create policy ride_messages_read_offer_driver on public.ride_messages
  for select to authenticated
  using (
    exists (
      select 1
        from public.ride_offers o
        join public.rides r on r.id = o.ride_id
        join public.providers p on p.id = o.driver_id
       where o.ride_id = ride_messages.ride_id
         and p.owner_id = auth.uid()
         and r.status = 'requested'
    )
  );
