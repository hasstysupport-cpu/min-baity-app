-- The order states the app drives, in one place.
--
-- The shop moves an order placed → accepted → preparing → ready, a courier
-- takes it ready → picked_up and closes it picked_up → delivered, and a refusal
-- or a cancel ends it as cancelled. If the orders table carries a check on
-- status, that check is what would refuse those words, so this migration drops
-- any status check it finds and writes the full list back.
--
-- Safe to run whether or not a check exists, and safe on data: if a row already
-- holds a status outside the list, nothing is added and the migration says so
-- instead of failing on the constraint.
do $$
declare
  con record;
  bad integer;
begin
  for con in
    select c.conname
      from pg_constraint c
      join pg_class rel on rel.oid = c.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
     where nsp.nspname = 'public'
       and rel.relname = 'orders'
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.orders drop constraint %I', con.conname);
  end loop;

  select count(*) into bad
    from public.orders
   where status not in ('placed', 'accepted', 'preparing', 'ready', 'picked_up', 'delivered', 'cancelled');

  if bad = 0 then
    alter table public.orders
      add constraint orders_status_check
      check (status in ('placed', 'accepted', 'preparing', 'ready', 'picked_up', 'delivered', 'cancelled'));
  else
    raise notice 'orders has % row(s) with a status outside the app list; left status unconstrained', bad;
  end if;
end $$;

-- A shop needs to see the order the moment it is placed, so the state column is
-- worth an index alongside the ones already there.
create index if not exists orders_status_idx on public.orders (status, created_at desc);
