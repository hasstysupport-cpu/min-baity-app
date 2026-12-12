-- Suspending a driver, and undoing it, as two halves of one contract.
--
-- The undo has to be exact. A driver suspended while still pending must come
-- back pending: restoring him to approved would approve a man nobody reviewed,
-- which is the accident this pair of functions exists to prevent. So the
-- suspension records the status it replaced in providers.suspended_from, and the
-- undo restores that exact value. Only a row suspended before this column existed
-- has no record, and only then may the caller pass an explicit fallback.
--
-- NOT APPLIED. This file is the contract for the panel team to review first.

begin;

alter table public.providers
  add column if not exists suspended_from text;

alter table public.providers
  drop constraint if exists providers_suspended_from_check;
alter table public.providers
  add constraint providers_suspended_from_check
  check (suspended_from is null or suspended_from in ('pending', 'approved', 'rejected'));

-- The record must not outlive the suspension it describes. A plain update that
-- moves a row out of 'suspended' without going through unsuspend_driver() would
-- otherwise leave a stale "restore to approved" on an approved row, and the next
-- suspension would overwrite it with the wrong value.
--
-- The trigger name sorts after providers_protect_review_fields on purpose:
-- Postgres fires same-timing triggers in name order, and that guard rewrites the
-- status back for a caller who is not an admin. Clearing the column before the
-- guard has had its say would let a driver wipe his own suspended_from by trying
-- to unsuspend himself.
create or replace function public.provider_suspended_from_sync()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.status is distinct from 'suspended' then
    new.suspended_from := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists providers_status_suspended_from on public.providers;
create trigger providers_status_suspended_from
  before update on public.providers
  for each row execute function public.provider_suspended_from_sync();

-- suspend_driver(p_driver_id, p_reason, p_actor) -> the status it replaced
create or replace function public.suspend_driver(
  p_driver_id uuid,
  p_reason text default null,
  p_actor uuid default null
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_status text;
  v_owner uuid;
  v_phone text;
  v_name text;
begin
  -- The project's own admin check, plus the service role the panel writes with:
  -- that client has no signed-in user of its own, so is_admin() is false there
  -- and a check without it would refuse the panel's own calls. Anonymous callers
  -- are still refused, their role is 'anon'.
  if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'not an admin' using errcode = '42501';
  end if;

  select p.status, p.owner_id, p.phone, p.name
    into v_status, v_owner, v_phone, v_name
  from public.providers p
  where p.id = p_driver_id and p.type = 'driver'
  for update;

  if not found then
    raise exception 'no driver with id %', p_driver_id using errcode = 'P0002';
  end if;

  if v_status = 'suspended' then
    raise exception 'driver % is already suspended', p_driver_id using errcode = '22023';
  end if;

  update public.providers
     set status = 'suspended',
         suspended_from = v_status
   where id = p_driver_id;

  insert into public.admin_audit (actor_id, action, target_profile_id, target_phone, note)
  values (
    coalesce(auth.uid(), p_actor),
    'driver_suspended',
    v_owner,
    v_phone,
    format('%s — suspended from %s%s',
           coalesce(v_name, p_driver_id::text),
           v_status,
           case when p_reason is null then '' else ' — ' || p_reason end)
  );

  return v_status;
end;
$function$;

-- unsuspend_driver(p_driver_id, p_fallback, p_note, p_actor) -> the status it restored
create or replace function public.unsuspend_driver(
  p_driver_id uuid,
  p_fallback text default null,
  p_note text default null,
  p_actor uuid default null
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_status text;
  v_from text;
  v_target text;
  v_owner uuid;
  v_phone text;
  v_name text;
begin
  if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'not an admin' using errcode = '42501';
  end if;

  select p.status, p.suspended_from, p.owner_id, p.phone, p.name
    into v_status, v_from, v_owner, v_phone, v_name
  from public.providers p
  where p.id = p_driver_id and p.type = 'driver'
  for update;

  if not found then
    raise exception 'no driver with id %', p_driver_id using errcode = 'P0002';
  end if;

  if v_status is distinct from 'suspended' then
    raise exception 'driver % is not suspended (status %)', p_driver_id, v_status
      using errcode = '22023';
  end if;

  -- The recorded status wins whenever there is one. The fallback is only for a
  -- row suspended before suspended_from existed, and it is never a guess: the
  -- caller has to name one of the three statuses a driver can hold.
  v_target := coalesce(v_from, p_fallback);

  if v_target is null then
    raise exception 'nothing to restore driver % to: it was suspended before the status was recorded, so pass an explicit fallback (pending, approved or rejected)', p_driver_id
      using errcode = '22023';
  end if;

  if v_target not in ('pending', 'approved', 'rejected') then
    raise exception 'driver % cannot be restored to %; only pending, approved or rejected', p_driver_id, v_target
      using errcode = '22023';
  end if;

  update public.providers
     set status = v_target,
         suspended_from = null,
         reject_reason = case when v_target = 'rejected' then reject_reason else null end
   where id = p_driver_id;

  insert into public.admin_audit (actor_id, action, target_profile_id, target_phone, note)
  values (
    coalesce(auth.uid(), p_actor),
    'driver_unsuspended',
    v_owner,
    v_phone,
    format('%s — restored to %s%s',
           coalesce(v_name, p_driver_id::text),
           v_target,
           case when p_note is null then '' else ' — ' || p_note end)
  );

  return v_target;
end;
$function$;

revoke all on function public.suspend_driver(uuid, text, uuid) from public, anon;
revoke all on function public.unsuspend_driver(uuid, text, text, uuid) from public, anon;
grant execute on function public.suspend_driver(uuid, text, uuid) to authenticated, service_role;
grant execute on function public.unsuspend_driver(uuid, text, text, uuid) to authenticated, service_role;

comment on function public.suspend_driver(uuid, text, uuid) is
  'Suspends a driver and records the status it replaced in providers.suspended_from. Admin or service role only. Writes one admin_audit row.';
comment on function public.unsuspend_driver(uuid, text, text, uuid) is
  'Restores a suspended driver to the status recorded at suspension, or to the explicit fallback when there is none. Refuses any other status. Admin or service role only. Writes one admin_audit row.';

commit;
