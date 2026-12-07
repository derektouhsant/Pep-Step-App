-- Correctness log for the chat-to-log assistant.
-- Paste this whole file into the Supabase SQL editor and run it once,
-- after 006_workout_session_day.sql. Safe to run again.
-- Do not run it from the app. Do not put the service role key in the app.
--
-- Each row is what the person said, what the parser inferred, which catalog
-- rows matched, and whether it was saved, confirmed, edited, undone, or refused.
-- Signed-in users can read and insert only their own rows. They cannot update
-- or delete rows from the client. delete_own_account() removes them.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.ai_log_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  raw_text text not null,
  parsed jsonb not null default '{}'::jsonb,
  matches jsonb not null default '{}'::jsonb,
  confidence text not null,
  action text not null,
  constraint ai_log_events_confidence_check check (confidence in ('high', 'low')),
  constraint ai_log_events_action_check check (action in ('saved', 'confirmed', 'edited', 'undone', 'refused', 'dismissed', 'chat'))
);

create index if not exists ai_log_events_user_created_idx
  on public.ai_log_events (user_id, created_at desc);

alter table public.ai_log_events enable row level security;

drop policy if exists "ai_log_events_select" on public.ai_log_events;
create policy "ai_log_events_select" on public.ai_log_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "ai_log_events_insert" on public.ai_log_events;
create policy "ai_log_events_insert" on public.ai_log_events
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

revoke all on table public.ai_log_events from public, anon, authenticated;
grant select, insert on table public.ai_log_events to authenticated;

comment on table public.ai_log_events is
  'Chat-to-log correctness events. Users can read and insert only their own rows.';

-- Keep account deletion explicit, including tables added after 002.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  uid := auth.uid();
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  delete from public.diary_days where user_id = uid;
  delete from public.custom_foods where user_id = uid;
  if to_regclass('public.custom_exercises') is not null then
    delete from public.custom_exercises where user_id = uid;
  end if;
  delete from public.workout_sessions where user_id = uid;
  delete from public.workout_plans where user_id = uid;
  if to_regclass('public.ai_log_events') is not null then
    delete from public.ai_log_events where user_id = uid;
  end if;
  delete from public.profiles where user_id = uid;

  delete from auth.users where id = uid;
end;
$$;

alter function public.delete_own_account() owner to postgres;

revoke all on function public.delete_own_account() from public;
revoke all on function public.delete_own_account() from anon;
grant execute on function public.delete_own_account() to authenticated;

comment on function public.delete_own_account() is
  'Deletes the signed-in user (auth.uid()) and their PepStep rows, including chat log events.';

notify pgrst, 'reload schema';
