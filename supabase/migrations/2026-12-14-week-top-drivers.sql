-- The driver of the week.
--
-- Every so often the town should say out loud who drove best. The rule is the
-- one a driver can repeat in the street: the highest average over the ratings
-- of the last seven days, and more ratings beats fewer at the same average.
-- One function, read by the customer's home and by the driver's own page, so
-- the badge and the strip can never disagree.

create or replace function public.week_top_drivers(lim int default 3, days int default 7)
returns table (
  id uuid,
  name text,
  average numeric,
  ratings int,
  photo_path text,
  vehicle_type text,
  plate text
)
language sql
security definer
stable
as $$
  select p.id,
         coalesce(nullif(btrim(p.name), ''), nullif(btrim(p.full_name), ''), 'سواق') as name,
         round(avg(r.stars)::numeric, 2) as average,
         count(*)::int as ratings,
         p.photo_path,
         p.vehicle_type,
         p.plate
    from public.ride_ratings r
    join public.providers p on p.id = r.driver_id
   where r.created_at >= now() - make_interval(days => greatest(days, 1))
   group by p.id, p.name, p.full_name, p.photo_path, p.vehicle_type, p.plate
  having count(*) >= 1
   order by round(avg(r.stars)::numeric, 2) desc, count(*) desc, max(r.created_at) desc
   limit greatest(lim, 1);
$$;

grant execute on function public.week_top_drivers(int, int) to anon, authenticated;
