-- When a trip actually started and actually ended.
--
-- The driver's public page shows his last trips with how long each one took,
-- and a duration cannot be invented from the row's created_at: that is when the
-- request was made, not when he moved. Both columns stay nullable, so a trip
-- that finished before this migration simply shows no duration.
alter table public.rides add column if not exists started_at timestamptz;
alter table public.rides add column if not exists finished_at timestamptz;

create index if not exists rides_driver_finished_idx on public.rides (driver_id, finished_at desc);

-- The trips a driver's page shows, through a function rather than the table.
--
-- A rider opening that page has no business reading other people's rides, and
-- the row-level policies on `rides` are not going to open for him. This returns
-- only what the page draws: where the trip went, when, how long, and the price.
-- No customer, no phone, no coordinates.
create or replace function public.driver_recent_trips(driver_id uuid, lim int default 4)
returns table (
  id uuid,
  pickup_text text,
  drop_text text,
  price numeric,
  created_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz
)
language sql
security definer
stable
as $$
  select r.id,
         r.pickup_text,
         r.drop_text,
         coalesce(r.final_price, r.offered_price) as price,
         r.created_at,
         r.started_at,
         r.finished_at
    from public.rides r
   where r.driver_id = $1
     and r.status = 'completed'
   order by r.created_at desc
   limit greatest(lim, 1);
$$;

grant execute on function public.driver_recent_trips(uuid, int) to anon, authenticated;
