-- One rating per finished ride, written by the customer who took it.
--
-- The average on the driver is kept by a trigger rather than by the app, so a
-- rating written from anywhere (the app today, the panel later) leaves the
-- driver's average and his count correct. The columns it fills, providers.rating
-- and providers.rating_count, already existed and nothing wrote them.

create table if not exists ride_ratings (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references rides(id) on delete cascade,
  customer_id uuid not null,
  driver_id uuid not null references providers(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique (ride_id)
);

create index if not exists ride_ratings_driver_idx on ride_ratings (driver_id, created_at desc);

alter table ride_ratings enable row level security;

-- The customer rates his own ride, once, and only after it has finished.
drop policy if exists ride_ratings_own_insert on ride_ratings;
create policy ride_ratings_own_insert on ride_ratings
  for insert to authenticated with check (
    customer_id = auth.uid()
    and exists (
      select 1 from rides r
      where r.id = ride_id
        and r.customer_id = auth.uid()
        and r.status = 'completed'
    )
  );

drop policy if exists ride_ratings_read on ride_ratings;
create policy ride_ratings_read on ride_ratings
  for select to authenticated using (true);

drop policy if exists ride_ratings_admin_all on ride_ratings;
create policy ride_ratings_admin_all on ride_ratings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Keep the driver's average and count in step with the rows.
create or replace function public.refresh_driver_rating(target uuid)
returns void
language plpgsql
security definer
as $$
begin
  update providers p
     set rating = coalesce((
           select round(avg(r.stars)::numeric, 2) from ride_ratings r where r.driver_id = target
         ), 0),
         rating_count = (select count(*) from ride_ratings r where r.driver_id = target)
   where p.id = target;
end;
$$;

create or replace function public.ride_ratings_after_change()
returns trigger
language plpgsql
security definer
as $$
begin
  perform public.refresh_driver_rating(coalesce(new.driver_id, old.driver_id));
  return null;
end;
$$;

drop trigger if exists ride_ratings_after_change on ride_ratings;
create trigger ride_ratings_after_change
  after insert or update or delete on ride_ratings
  for each row execute function public.ride_ratings_after_change();
