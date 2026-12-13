-- Who the driver is picking up.
--
-- The driver's request screen showed «الزبون» with no number: the number lives
-- on the customer's profile row, and the profiles table only hands a row to its
-- owner (or the admin). Opening that table to drivers would let any driver read
-- any customer, so instead this is one narrow question with a narrow answer:
--
--   "for this ride, which the caller may already see in his own request list,
--    what is the customer's name and number?"
--
-- The rule is exactly the one the rides policies already use: a ride is visible
-- to a driver while it is still an open request, or once it is his. Nothing
-- else is returned, no other column, and no caller without a driver row gets
-- anything.

create or replace function public.ride_customer_contact(p_ride_id uuid)
returns table (full_name text, phone text)
language sql
stable
security definer
set search_path to public
as $$
  select pr.full_name, pr.phone
    from public.rides r
    join public.profiles pr on pr.id = r.customer_id
   where r.id = p_ride_id
     and exists (
       select 1
         from public.providers p
        where p.owner_id = auth.uid()
          and p.type = 'driver'
          and (r.status = 'requested' or r.driver_id = p.id)
     );
$$;

comment on function public.ride_customer_contact(uuid) is
  'The customer name and phone for a ride the calling driver may see (open request, or his own ride). Nothing else.';

revoke all on function public.ride_customer_contact(uuid) from public;
grant execute on function public.ride_customer_contact(uuid) to authenticated;
