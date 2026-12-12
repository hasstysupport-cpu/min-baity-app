-- Driver verification for the rides app.
--
-- A driver signs himself up with his name, his phone, his vehicle and its plate,
-- and three pictures: his ID card, a selfie, and the vehicle. The account stays
-- 'pending' until an admin approves it, and each picture is reviewed on its own
-- so one bad photo sends back one picture, not the whole application.
--
-- Additive only: every statement is safe to run twice.

alter table public.providers
  add column if not exists plate text,
  add column if not exists terms_accepted_at timestamptz;

-- One row per document, so a rejection names the picture it belongs to.
create table if not exists public.driver_documents (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers(id) on delete cascade,
  kind text not null check (kind in ('id_card', 'selfie', 'vehicle')),
  path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  uploaded_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

create index if not exists driver_documents_provider_idx on public.driver_documents (provider_id);

alter table public.driver_documents enable row level security;

drop policy if exists driver_documents_admin_all on public.driver_documents;
create policy driver_documents_admin_all on public.driver_documents
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists driver_documents_own_select on public.driver_documents;
create policy driver_documents_own_select on public.driver_documents
  for select to authenticated using (
    provider_id in (select id from public.providers where owner_id = auth.uid())
  );

drop policy if exists driver_documents_own_insert on public.driver_documents;
create policy driver_documents_own_insert on public.driver_documents
  for insert to authenticated with check (
    provider_id in (select id from public.providers where owner_id = auth.uid())
  );

-- A driver may replace his own document, and may only ever write a pending row:
-- the status of a document is the admin's to set.
drop policy if exists driver_documents_own_update on public.driver_documents;
create policy driver_documents_own_update on public.driver_documents
  for update to authenticated
  using (provider_id in (select id from public.providers where owner_id = auth.uid()))
  with check (
    status = 'pending'
    and provider_id in (select id from public.providers where owner_id = auth.uid())
  );

-- 'rejected' is a state a driver account can be in: one picture came back and
-- the account is out of the queue until he replaces it. The original constraint
-- only knew about pending, approved and suspended.
alter table public.providers drop constraint if exists providers_status_check;
alter table public.providers add constraint providers_status_check
  check (status in ('pending', 'approved', 'suspended', 'rejected'));

-- The panel writes with the service role, which has no signed-in user of its
-- own. The old guard only asked is_admin(), so it refused the panel's own
-- approval and no provider could be approved from the panel at all. Anonymous
-- callers stay refused: their role is 'anon', not 'service_role'.
create or replace function public.guard_provider_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status
     and new.status = 'approved'
     and not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'provider status can only be approved by an admin'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- The account's own state is the admin's to change. Without this a driver could
-- write status = 'approved' on his own row, because the update policy only
-- checks that the row is his.
create or replace function public.protect_provider_review_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- An admin in the panel, or the panel's own service-role client (which has no
  -- auth.uid at all), may set the review fields. Everyone else, the driver
  -- included, gets them pinned to what they were.
  if public.is_admin() or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  -- A driver may put his own account back in the queue after a picture came
  -- back. That is the whole re-upload loop: rejected -> pending, never approved.
  if old.owner_id = auth.uid()
     and new.status = 'pending'
     and old.status in ('pending', 'rejected') then
    new.status := 'pending';
    new.reject_reason := null;
    new.verified := old.verified;
    new.verified_at := old.verified_at;
    new.verified_by := old.verified_by;
    return new;
  end if;

  new.status := old.status;
  new.reject_reason := old.reject_reason;
  new.verified := old.verified;
  new.verified_at := old.verified_at;
  new.verified_by := old.verified_by;
  return new;
end;
$$;

drop trigger if exists providers_protect_review_fields on public.providers;
create trigger providers_protect_review_fields
  before update on public.providers
  for each row execute function public.protect_provider_review_fields();

-- The pictures are identity documents, so they live in the private bucket, one
-- folder per account, and nobody reads another account's folder.
drop policy if exists identity_own_insert on storage.objects;
create policy identity_own_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'identity'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists identity_own_select on storage.objects;
create policy identity_own_select on storage.objects
  for select to authenticated using (
    bucket_id = 'identity'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists identity_admin_all on storage.objects;
create policy identity_admin_all on storage.objects
  for all to authenticated using (bucket_id = 'identity' and public.is_admin())
  with check (bucket_id = 'identity' and public.is_admin());
