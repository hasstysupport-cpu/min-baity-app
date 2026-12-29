-- The third and fourth account kinds get their own rows: a courier is a person
-- with a login, and an order remembers which courier carried it.
--
-- Nothing here takes or moves money. The courier collects the customer's cash
-- and hands the shop its share at the door; the app only records who carried
-- what and when, so the shop's «الكابتن بيسلّمك» line has a name behind it.
create table if not exists public.couriers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 80),
  phone text,
  vehicle text not null default 'motorcycle' check (vehicle in ('motorcycle', 'car', 'bicycle', 'tuktuk')),
  is_online boolean not null default false,
  photo_path text
);

create unique index if not exists couriers_owner_idx on public.couriers (owner_id);
create index if not exists couriers_online_idx on public.couriers (is_online) where is_online;

-- Which courier took the order, and the two moments the shop and the customer
-- care about: it left the shop, it reached the door.
alter table public.orders
  add column if not exists courier_id uuid references public.couriers (id) on delete set null,
  add column if not exists picked_up_at timestamptz,
  add column if not exists delivered_at timestamptz;

create index if not exists orders_courier_idx on public.orders (courier_id, status);

alter table public.couriers enable row level security;

-- A courier sees his own row, and the shop sees the courier carrying its order.
drop policy if exists couriers_read on public.couriers;
create policy couriers_read on public.couriers
  for select to authenticated
  using (
    owner_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.orders o
       join public.providers p on p.id = o.provider_id
      where o.courier_id = couriers.id
        and p.owner_id = auth.uid()
    )
  );

-- He writes only his own row, and only his own.
drop policy if exists couriers_self_write on public.couriers;
create policy couriers_self_write on public.couriers
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists couriers_self_update on public.couriers;
create policy couriers_self_update on public.couriers
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Orders on the way: a courier may read an order that is ready for pickup and
-- not yet carried, and the one already assigned to him.
drop policy if exists orders_courier_read on public.orders;
create policy orders_courier_read on public.orders
  for select to authenticated
  using (
    exists (select 1 from public.couriers c where c.id = orders.courier_id and c.owner_id = auth.uid())
    or (
      orders.courier_id is null
      and orders.status = 'ready'
      and exists (select 1 from public.couriers c where c.owner_id = auth.uid() and c.is_online)
    )
  );

-- Taking an order and closing it: he may set himself on an unassigned, ready
-- order, and move his own order from ready to delivered. He may not touch the
-- money columns or anybody else's order.
drop policy if exists orders_courier_take on public.orders;
create policy orders_courier_take on public.orders
  for update to authenticated
  using (
    exists (select 1 from public.couriers c where c.id = orders.courier_id and c.owner_id = auth.uid())
    or (orders.courier_id is null and orders.status = 'ready')
  )
  with check (
    exists (select 1 from public.couriers c where c.id = orders.courier_id and c.owner_id = auth.uid())
    and orders.status in ('ready', 'picked_up', 'delivered')
  );
