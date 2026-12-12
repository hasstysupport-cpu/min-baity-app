-- Stop a signed-in user from making himself an admin.
--
-- profiles_update_own lets a user update his own row, the table grant covers
-- every column, and nothing guarded `role`. One PATCH with the public anon key
-- and his own token turned any customer into is_admin() = true, which unlocks
-- the admin RLS on profiles, providers, rides and admin_audit, and the panel's
-- login gate as well. Proved against this project on 2026-12-12.
--
-- The only self-service role change the app makes is a customer becoming a
-- driver at registration (app/(auth)/register.js). Everything else is an admin
-- decision, and an admin is either is_admin() or the service role.
--
-- Writers of profiles.role checked before writing this: register.js (customer ->
-- driver), handle_new_user (insert only, no role), delete_my_data (does not
-- touch role), delete_my_account (deletes the row), the panel (reads only).
--
-- Applied 2026-12-12.

begin;

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    if new.role is null then
      new.role := 'customer';
    end if;
    if new.role <> 'customer'
       and not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
      new.role := 'customer';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role then
    if public.is_admin() or coalesce(auth.role(), '') = 'service_role' then
      return new;
    end if;

    if old.id = auth.uid() and old.role = 'customer' and new.role = 'driver' then
      return new;
    end if;

    raise exception 'role can only be changed by an admin' using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
  before insert or update on public.profiles
  for each row execute function public.protect_profile_role();

commit;
