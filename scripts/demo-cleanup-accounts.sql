-- The demo accounts and everything they own. The fence is the list: nothing
-- outside public.demo_fence is touched, so a real rider's ride and the admin
-- account stay exactly where they are.
begin;

create temp table doomed on commit drop as
  select profile_id, provider_id from public.demo_fence;

delete from public.rides
 where customer_id in (select profile_id from doomed)
    or driver_id in (select provider_id from doomed where provider_id is not null);

delete from public.driver_locations where driver_id in (select provider_id from doomed where provider_id is not null);
delete from public.driver_documents where provider_id in (select provider_id from doomed where provider_id is not null);
delete from public.reviews where provider_id in (select provider_id from doomed where provider_id is not null);
delete from public.providers where id in (select provider_id from doomed where provider_id is not null);
delete from public.push_tokens where user_id in (select profile_id from doomed);
delete from public.profiles where id in (select profile_id from doomed);
delete from auth.users where id in (select profile_id from doomed);

commit;
