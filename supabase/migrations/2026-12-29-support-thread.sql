-- The office answers, and the person can answer back.
--
-- A report used to be a one-way ticket: the office moved its status and wrote a
-- note, and the person read it. That is not a conversation, and the orders app
-- he approved has the conversation. This adds the replies, in order, under the
-- report they belong to. The office writes as 'office'; the person writes as
-- 'user' and only on his own report.
create table if not exists public.support_report_replies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  report_id uuid not null references public.support_reports (id) on delete cascade,
  author_role text not null check (author_role in ('office', 'user')),
  body text not null check (length(btrim(body)) between 1 and 2000)
);

create index if not exists support_report_replies_idx
  on public.support_report_replies (report_id, created_at);

alter table public.support_report_replies enable row level security;

-- Reading a thread: the person who wrote the report, or the office.
drop policy if exists support_replies_read on public.support_report_replies;
create policy support_replies_read on public.support_report_replies
  for select to authenticated
  using (
    exists (
      select 1 from public.support_reports r
       where r.id = support_report_replies.report_id
         and (r.user_id = auth.uid() or public.is_admin())
    )
  );

-- Writing into a thread: the person may only add his own words, never the
-- office's, and never onto a report that is not his.
drop policy if exists support_replies_user_insert on public.support_report_replies;
create policy support_replies_user_insert on public.support_report_replies
  for insert to authenticated
  with check (
    author_role = 'user'
    and exists (
      select 1 from public.support_reports r
       where r.id = support_report_replies.report_id
         and r.user_id = auth.uid()
    )
  );

drop policy if exists support_replies_admin_all on public.support_report_replies;
create policy support_replies_admin_all on public.support_report_replies
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
