-- The errand needs an answer.
--
-- The customer asks while the driver is on the way; the driver says yes or no,
-- and the customer sees which. Without that, a request the driver never read
-- looks the same as one he agreed to.
--
-- The customer's own write puts the request back to 'pending' and clears the
-- old answer, so a second request is never shown as already accepted. Only the
-- driver of that ride may answer, and only a pending request can be answered.

alter table public.rides
  add column if not exists errand_status text,
  add column if not exists errand_answered_at timestamptz;

alter table public.rides drop constraint if exists rides_errand_status_check;
alter table public.rides
  add constraint rides_errand_status_check
  check (errand_status is null or errand_status in ('pending', 'accepted', 'declined'));

create or replace function public.protect_ride_errand()
returns trigger
language plpgsql
security definer
as $$
begin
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
    if new.errand_text is null then
      new.errand_status := null;
      new.errand_answered_at := null;
    else
      new.errand_status := 'pending';
      new.errand_answered_at := null;
    end if;
  elsif new.errand_status is distinct from old.errand_status then
    if auth.role() = 'service_role' then
      new.errand_answered_at := now();
      return new;
    end if;
    if not exists (
      select 1 from public.providers p
      where p.id = old.driver_id and p.owner_id = auth.uid()
    ) then
      raise exception 'only the driver of this ride answers the errand';
    end if;
    if coalesce(old.errand_status, '') <> 'pending' then
      raise exception 'the errand is not waiting for an answer';
    end if;
    if new.errand_status not in ('accepted', 'declined') then
      raise exception 'the answer is yes or no';
    end if;
    new.errand_answered_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists rides_protect_errand on public.rides;
create trigger rides_protect_errand
  before update on public.rides
  for each row execute function public.protect_ride_errand();
