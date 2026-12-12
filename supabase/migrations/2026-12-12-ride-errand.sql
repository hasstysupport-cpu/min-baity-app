-- Something the customer needs picked up on the way: a note and what he pays for
-- the delivery of it.
--
-- The note belongs to the customer of that ride, and only while the ride is
-- running: a finished ride is a record, not a shopping list. The fee is money, so
-- it is added to the fare the driver sees, never subtracted from it.

alter table rides
  add column if not exists errand_text text,
  add column if not exists errand_fee numeric not null default 0;

create or replace function public.protect_ride_errand()
returns trigger
language plpgsql
security definer
as $$
begin
  -- Only the customer of the ride may write the errand, and only while it runs.
  if (new.errand_text is distinct from old.errand_text)
     or (new.errand_fee is distinct from old.errand_fee) then
    if auth.role() = 'service_role' then
      return new;
    end if;
    if auth.uid() is distinct from old.customer_id then
      raise exception 'the errand belongs to the customer of this ride';
    end if;
    if old.status not in ('accepted', 'arriving', 'started') then
      raise exception 'the ride is not running';
    end if;
    if coalesce(new.errand_fee, 0) < 0 or coalesce(new.errand_fee, 0) > 200 then
      raise exception 'the delivery fee is out of range';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rides_protect_errand on rides;
create trigger rides_protect_errand
  before update on rides
  for each row execute function public.protect_ride_errand();
