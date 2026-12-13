-- The AI driver: a demo driver answers a request with his own price, the rider
-- answers with a number, and they settle it between them.
--
-- This migration is the whole server side of that, minus the model call itself,
-- which lives in the ride-negotiation edge function:
--
--   demo_fence          who the simulation may act for: the demo drivers, the
--                       demo customers, and his own two accounts. Nothing else.
--   ride_negotiations   one row per haggling ride: the driver's private floor,
--                       his last number, the rider's last number, the rounds.
--   triggers            a new request, a new rider number, and a new rider chat
--                       message each post to the edge function, which is where
--                       the driver decides. No app change was needed for any of
--                       them: the app already polls the offers and subscribes to
--                       the chat and the ride row.
--
-- One flag stops all of it: app_settings.demo_sim_enabled. Every trigger and
-- the function itself read it first, so turning it off leaves the demo inert.
--
-- The auto-accept trigger this replaces is dropped at the bottom: the driver
-- answering with his price is what takes a ride now.

create table if not exists public.demo_fence (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('driver', 'customer')),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  provider_id uuid references public.providers(id) on delete cascade,
  label text,
  created_at timestamptz not null default now(),
  unique (kind, profile_id)
);

comment on table public.demo_fence is
  'The only accounts the AI simulation may act for: ten demo drivers, five demo customers, and his own two accounts.';

alter table public.demo_fence enable row level security;

insert into public.demo_fence (kind, profile_id, provider_id, label) values
  ('driver',   '372b8192-38d0-4485-8308-8bbe9c7e3dd3', '1d034021-5455-4cd3-ba20-0b66c89a7601', 'أشرف مصطفى'),
  ('driver',   '3882f208-93f6-4bf6-8054-fbd2480f0a0d', '18e36239-3a41-4b78-8afa-d010ee118ce9', 'وليد الشرقاوي'),
  ('driver',   'af59904c-d9fd-497a-b03a-ee53708ce651', '7aae6ab6-368b-4653-9eb3-2c28d4874af1', 'حسين الجمل'),
  ('driver',   'a1efd9bf-190d-4ea9-a86d-561962028c65', '28cfb0e0-ee9a-4c96-bf95-ceca6dcad9d3', 'مصطفى الحديدي'),
  ('driver',   'fecc6a78-3553-4e49-a5fe-94b4cf3289a0', '2b1f491c-3e1e-418e-99ab-5461eef52ee4', 'عماد النجار'),
  ('driver',   'c9bf2e1a-99c7-4d1c-a1c4-c27f3160269e', '8213d9a0-8baf-499e-94c1-8fafc922e75b', 'رمضان سالم'),
  ('driver',   'b03007c3-cd87-4df7-a016-06e0a3f08e58', '8ac45578-0386-4b5a-a21c-5dfde2dac39e', 'عاطف الديب'),
  ('driver',   'ca22a4e1-8f33-4355-a792-ebd003e64fa0', '82ce21f6-fbdd-4a8e-b6d4-bad333546240', 'حسن الشاذلي'),
  ('driver',   '61a00530-31e9-4584-a3c1-7570c210c2b1', '1dcd6bcd-de2f-409e-9e5c-5568f3f2cf29', 'سيد أبو المجد'),
  ('driver',   '9018773a-63e2-4ea4-89c5-dcfa7db5ecc1', 'aa872cfa-f0a2-4987-a4da-447f8c283ed2', 'محمد فتحي'),
  ('customer', '5d8ae490-193f-4e74-8b0d-328449b119e2', null, 'أحمد سيد'),
  ('customer', '9e65f02e-abd8-47cc-8475-7dbfe437d2eb', null, 'منى إبراهيم'),
  ('customer', 'e48338f8-8022-4c16-9b3a-d2eb7ec52497', null, 'كريم عبد الله'),
  ('customer', '62dd3bbe-5134-4493-916b-2f5f4a82b828', null, 'سارة حسن'),
  ('customer', '6dbb1d18-6da7-4ffd-a4a3-d16a1c647b61', null, 'ياسمين محمد'),
  ('customer', '509ed14c-8f76-4704-88e5-3121b6d8ea2b', null, 'محمود')
on conflict do nothing;

create table if not exists public.ride_negotiations (
  ride_id uuid primary key references public.rides(id) on delete cascade,
  driver_id uuid not null references public.providers(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'agreed', 'declined', 'abandoned')),
  round integer not null default 1,
  driver_price numeric(10, 2) not null,
  driver_floor numeric(10, 2) not null,
  customer_price numeric(10, 2),
  last_customer_price numeric(10, 2),
  agreed_price numeric(10, 2),
  transcript jsonb not null default '[]'::jsonb,
  pending_since timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ride_negotiations add column if not exists pending_since timestamptz;

comment on table public.ride_negotiations is
  'The driver side of the haggling: his private floor, his last number, the rider last number, and every round in the transcript.';

alter table public.ride_negotiations enable row level security;

drop policy if exists ride_negotiations_read on public.ride_negotiations;
create policy ride_negotiations_read on public.ride_negotiations
  for select to authenticated
  using (
    exists (
      select 1 from public.rides r
      where r.id = ride_negotiations.ride_id
        and (r.customer_id = auth.uid() or exists (
          select 1 from public.providers p where p.id = r.driver_id and p.owner_id = auth.uid()
        ))
    )
  );

grant select on public.ride_negotiations to authenticated;

-- The one switch for the AI driver. The older demo_sim_enabled key stays where
-- it is and now drives nothing: it used to wake the silent auto-accept.
insert into public.app_settings (key, value, label)
values ('ai_negotiation_enabled', '{"enabled": true}'::jsonb, 'سواق الذكاء الاصطناعي: مفتاح واحد بيشغّل وبيوقف التفاوض')
on conflict (key) do nothing;

update public.app_settings set value = '{"enabled": false}'::jsonb, updated_at = now()
 where key = 'demo_sim_enabled';

create or replace function public.demo_simulation_on()
returns boolean
language sql
stable
security definer
set search_path to public
as $$
  select coalesce((value ->> 'enabled')::boolean, false)
    from public.app_settings
   where key = 'ai_negotiation_enabled';
$$;

drop function if exists public.demo_negotiation_post(text, uuid, uuid);

create or replace function public.demo_negotiation_post(p_action text, p_ride_id uuid, p_message_id uuid default null, p_retry boolean default false)
returns void
language plpgsql
security definer
set search_path to public
as $$
declare
  v_key text;
  v_url text := 'https://bbufyzatmeuhjmkoqrmc.supabase.co/functions/v1/ride-negotiation';
begin
  if not coalesce(public.demo_simulation_on(), false) then
    return;
  end if;

  select decrypted_secret into v_key
    from vault.decrypted_secrets
   where name = 'demo_service_role_key'
   limit 1;
  if v_key is null then
    raise warning 'demo_service_role_key is missing from the vault: the AI driver cannot answer';
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body := jsonb_build_object('action', p_action, 'ride_id', p_ride_id, 'message_id', p_message_id, 'retry', p_retry),
    timeout_milliseconds := 25000
  );
end;
$$;

create or replace function public.demo_negotiation_on_request()
returns trigger
language plpgsql
security definer
set search_path to public
as $$
begin
  if new.status = 'requested' and new.driver_id is null then
    perform public.demo_negotiation_post('offer', new.id, null);
  end if;
  return new;
end;
$$;

create or replace function public.demo_negotiation_on_number()
returns trigger
language plpgsql
security definer
set search_path to public
as $$
begin
  if new.status = 'requested'
     and new.driver_id is null
     and coalesce(new.offered_price, 0) > 0
     and new.offered_price is distinct from old.offered_price then
    perform public.demo_negotiation_post('counter', new.id, null);
  end if;
  return new;
end;
$$;

create or replace function public.demo_negotiation_on_message()
returns trigger
language plpgsql
security definer
set search_path to public
as $$
begin
  if new.sender_role = 'customer' then
    perform public.demo_negotiation_post('chat', new.ride_id, new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists rides_ai_driver_offer on public.rides;
create trigger rides_ai_driver_offer
  after insert on public.rides
  for each row execute function public.demo_negotiation_on_request();

drop trigger if exists rides_ai_driver_counter on public.rides;
create trigger rides_ai_driver_counter
  after update of offered_price on public.rides
  for each row execute function public.demo_negotiation_on_number();

drop trigger if exists ride_messages_ai_driver_reply on public.ride_messages;
create trigger ride_messages_ai_driver_reply
  after insert on public.ride_messages
  for each row execute function public.demo_negotiation_on_message();

drop trigger if exists rides_demo_sim_auto_accept on public.rides;
drop function if exists public.demo_sim_auto_accept();

-- ---------------------------------------------------------------------------
-- a lost call is not a lost answer
-- ---------------------------------------------------------------------------
-- A cold function start can outlast the HTTP timeout, and then the rider's
-- number sits there with no answer. Once a minute this looks for a number or a
-- chat message the driver never answered and asks again. The function's own
-- claim on the number keeps this from answering the same number twice.

create or replace function public.demo_negotiation_retry()
returns void
language plpgsql
security definer
set search_path to public
as $$
declare
  r record;
begin
  if not coalesce(public.demo_simulation_on(), false) then
    return;
  end if;

  for r in
    select n.ride_id
      from public.ride_negotiations n
      join public.rides rd on rd.id = n.ride_id
     where n.status = 'open'
       and n.pending_since is not null
       and n.pending_since < now() - interval '25 seconds'
       and rd.status = 'requested'
       and rd.driver_id is null
     limit 5
  loop
    update public.ride_negotiations set pending_since = null where ride_id = r.ride_id;
    perform public.demo_negotiation_post('counter', r.ride_id, null, true);
  end loop;

  for r in
    select m.ride_id, m.id
      from public.ride_messages m
      join public.ride_negotiations n on n.ride_id = m.ride_id
     where m.sender_role = 'customer'
       and m.created_at between now() - interval '5 minutes' and now() - interval '40 seconds'
       and not exists (
         select 1 from public.ride_messages d
          where d.ride_id = m.ride_id and d.sender_role = 'driver' and d.created_at > m.created_at
       )
       and not exists (
         select 1 from public.ride_messages c
          where c.ride_id = m.ride_id and c.sender_role = 'customer' and c.created_at > m.created_at
       )
     limit 5
  loop
    perform public.demo_negotiation_post('chat', r.ride_id, r.id);
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'demo-negotiation-retry') then
    perform cron.unschedule('demo-negotiation-retry');
  end if;
end $$;

select cron.schedule('demo-negotiation-retry', '* * * * *', $cron$select public.demo_negotiation_retry()$cron$);
