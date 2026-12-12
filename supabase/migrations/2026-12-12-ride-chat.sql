-- The thread between the customer and the driver of one ride.
--
-- Scoped to the ride, not to the pair of people: a driver who carried someone
-- last week should not keep a channel to them afterwards. Reading and writing are
-- limited to the two sides of that ride, checked through the ride row itself.

create table if not exists ride_messages (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references rides(id) on delete cascade,
  sender_id uuid not null,
  sender_role text not null check (sender_role in ('customer', 'driver')),
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists ride_messages_ride_idx on ride_messages (ride_id, created_at);

alter table ride_messages enable row level security;

-- Who is on this ride: the customer himself, or the owner of the driver row.
create or replace function public.on_this_ride(target_ride uuid)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
      from rides r
      left join providers p on p.id = r.driver_id
     where r.id = target_ride
       and (r.customer_id = auth.uid() or p.owner_id = auth.uid())
  );
$$;

drop policy if exists ride_messages_read on ride_messages;
create policy ride_messages_read on ride_messages
  for select to authenticated using (public.on_this_ride(ride_id));

drop policy if exists ride_messages_send on ride_messages;
create policy ride_messages_send on ride_messages
  for insert to authenticated with check (
    sender_id = auth.uid() and public.on_this_ride(ride_id)
  );

drop policy if exists ride_messages_admin_all on ride_messages;
create policy ride_messages_admin_all on ride_messages
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- A message has to arrive on the other phone while the ride is running, so the
-- table goes into the realtime publication like the positions did.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'ride_messages'
  ) then
    alter publication supabase_realtime add table ride_messages;
  end if;
end $$;
