-- Local calendar day for a workout session.
-- Run in the Supabase SQL editor (Dashboard → SQL → New query) after
-- 001_pepstep_sync.sql. Safe to run more than once. Do not run it from the app.
--
-- Until this column exists, PepStep still saves workouts and still groups them
-- on the device by the finish time in the phone's timezone. After it exists,
-- a workout logged for a chosen day keeps that day across phones.
-- The anon key stays in the app. This script never uses the service role.
-- Existing row-level security on workout_sessions is unchanged.

alter table public.workout_sessions
  add column if not exists day date;

comment on column public.workout_sessions.day is
  'Local calendar day the workout is logged on (YYYY-MM-DD). Null means group by finished_at in the viewer timezone.';

create index if not exists workout_sessions_user_day_idx
  on public.workout_sessions (user_id, day);

notify pgrst, 'reload schema';
