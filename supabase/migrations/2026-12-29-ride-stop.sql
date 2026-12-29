-- A stop on the way, and the price for it agreed in the chat.
--
-- The rider adds a place to pass by while the driver is already moving. The
-- driver is the one who says yes, because it is his route that changes, and the
-- money is agreed between the two of them in the thread, not typed into a box
-- by the rider. So: the stop lives on the ride, the offer lives in the chat, and
-- an accepted offer is what writes the stop's price.

alter table public.rides
  add column if not exists stop_text text,
  add column if not exists stop_status text,
  add column if not exists stop_extra_minutes int,
  add column if not exists stop_extra_km numeric,
  add column if not exists stop_price numeric;

alter table public.rides drop constraint if exists rides_stop_status_check;
alter table public.rides add constraint rides_stop_status_check
  check (stop_status is null or stop_status in ('asked', 'accepted', 'declined'));

alter table public.ride_messages
  add column if not exists offer_price numeric,
  add column if not exists offer_state text;

alter table public.ride_messages drop constraint if exists ride_messages_offer_state_check;
alter table public.ride_messages add constraint ride_messages_offer_state_check
  check (offer_state is null or offer_state in ('open', 'accepted', 'declined'));

-- The rider asks for a stop. Only the customer of that ride, only while the
-- driver is on the way, and only a place with a name on it.
create or replace function public.ask_ride_stop(
  target_ride uuid,
  place text,
  extra_minutes int default null,
  extra_km numeric default null
)
returns public.rides
language plpgsql
security definer
as $$
declare
  updated public.rides;
begin
  if btrim(coalesce(place, '')) = '' then
    raise exception 'اكتب اسم المكان';
  end if;

  update public.rides r
     set stop_text = btrim(place),
         stop_status = 'asked',
         stop_extra_minutes = extra_minutes,
         stop_extra_km = extra_km,
         stop_price = null
   where r.id = target_ride
     and r.customer_id = auth.uid()
     and r.status in ('accepted', 'arriving', 'started')
  returning * into updated;

  if updated.id is null then
    raise exception 'المشوار مش متاح دلوقتي';
  end if;

  return updated;
end;
$$;

-- The driver's answer. Accepting moves his route; refusing leaves the trip
-- exactly as it was, and the rider is told either way.
create or replace function public.answer_ride_stop(target_ride uuid, accept boolean)
returns public.rides
language plpgsql
security definer
as $$
declare
  updated public.rides;
begin
  update public.rides r
     set stop_status = case when accept then 'accepted' else 'declined' end
   where r.id = target_ride
     and r.stop_status = 'asked'
     and exists (
       select 1 from public.providers p
        where p.id = r.driver_id and p.owner_id = auth.uid()
     )
  returning * into updated;

  if updated.id is null then
    raise exception 'مفيش محطة مستنية ردك على المشوار ده';
  end if;

  return updated;
end;
$$;

-- A price said in the thread: the driver names it, the rider answers it. The
-- answer is one function so neither side can settle the other's message.
create or replace function public.answer_ride_offer(message_id uuid, accept boolean)
returns public.ride_messages
language plpgsql
security definer
as $$
declare
  message public.ride_messages;
  ride uuid;
begin
  select * into message from public.ride_messages m where m.id = message_id;
  if message.id is null then
    raise exception 'العرض مش موجود';
  end if;
  if message.sender_role <> 'driver' then
    raise exception 'العرض ده مش من السواق';
  end if;
  if not public.on_this_ride(message.ride_id) then
    raise exception 'العرض ده مش على مشوارك';
  end if;
  if message.offer_state is distinct from 'open' then
    return message;
  end if;

  update public.ride_messages m
     set offer_state = case when accept then 'accepted' else 'declined' end
   where m.id = message_id
  returning * into message;

  if accept then
    ride := message.ride_id;
    update public.rides r
       set stop_price = message.offer_price,
           stop_status = 'accepted'
     where r.id = ride
       and r.customer_id = auth.uid();
  end if;

  return message;
end;
$$;

grant execute on function public.ask_ride_stop(uuid, text, int, numeric) to authenticated;
grant execute on function public.answer_ride_stop(uuid, boolean) to authenticated;
grant execute on function public.answer_ride_offer(uuid, boolean) to authenticated;
