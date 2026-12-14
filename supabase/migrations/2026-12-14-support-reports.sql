-- A problem report is a ticket, not a conversation.
--
-- The person writes what happened, the report travels with the ride when there
-- is one, and it sits in the panel with a status he can read back in the app.
-- Nobody can edit his own ticket afterwards, and nobody but the panel can move
-- its status, so what the person reads is what the office decided.

create table if not exists public.support_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ride_id uuid references public.rides (id) on delete set null,
  role text not null default 'customer' check (role in ('customer', 'driver')),
  category text not null,
  message text not null check (length(btrim(message)) between 10 and 2000),
  photo_url text,
  status text not null default 'open' check (status in ('open', 'fixing', 'closed')),
  status_note text
);

create index if not exists support_reports_user_idx
  on public.support_reports (user_id, created_at desc);
create index if not exists support_reports_status_idx
  on public.support_reports (status, created_at desc);

alter table public.support_reports enable row level security;

drop policy if exists support_reports_own_insert on public.support_reports;
create policy support_reports_own_insert on public.support_reports
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists support_reports_read on public.support_reports;
create policy support_reports_read on public.support_reports
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists support_reports_admin_all on public.support_reports;
create policy support_reports_admin_all on public.support_reports
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.touch_support_report()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists support_reports_touch on public.support_reports;
create trigger support_reports_touch
  before update on public.support_reports
  for each row execute function public.touch_support_report();
