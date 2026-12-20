-- Why a ride was cancelled, as one of a small closed set, never free text.
--
-- The rider and the driver both cancel, and today the ride row keeps only the
-- fact that it happened: his history shows «اتلغت» with nothing after it, the
-- driver cannot tell a no-show from a change of mind, and the office cannot
-- count why rides die. A chat message was the cheap way to carry this and it is
-- the wrong one: it is not countable, it invites personal detail into a thread
-- other people read, and nothing in the panel shows a ride's thread, so support
-- would never see it.
--
-- Two columns, both nullable, both meaningless unless status = 'cancelled':
--   cancel_reason  one of the ids below
--   cancelled_by   which side cancelled
--
-- A check constraint, not an enum: adding a reason later is a one-line change
-- and the values read in the panel without a lookup table.

alter table public.rides
  add column if not exists cancel_reason text,
  add column if not exists cancelled_by text;

alter table public.rides
  drop constraint if exists rides_cancel_reason_check;
alter table public.rides
  add constraint rides_cancel_reason_check
  check (
    cancel_reason is null
    or cancel_reason in (
      -- the rider's reasons
      'driver_late',      -- السواق اتأخر
      'cant_find',        -- مش لاقي السواق
      'price_high',       -- الأجرة عالية
      'booked_by_mistake',-- طلبت بالغلط
      'changed_mind',     -- غيرت رأيي
      -- the driver's reasons
      'customer_missing', -- العميل مش موجود
      'wrong_address',    -- العنوان غلط
      'vehicle_trouble',  -- مشكلة في العربية
      'fare_disagreement' -- مش اتفاق على الأجرة
    )
  );

alter table public.rides
  drop constraint if exists rides_cancelled_by_check;
alter table public.rides
  add constraint rides_cancelled_by_check
  check (cancelled_by is null or cancelled_by in ('customer', 'driver'));

-- Why a ride died, counted: the office question this answers.
create index if not exists rides_cancel_reason_idx
  on public.rides (cancel_reason, created_at desc)
  where cancel_reason is not null;
