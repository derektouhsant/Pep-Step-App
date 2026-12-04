import { isoFromTs } from './utils.js';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar day stored on a workout, or '' when the value is not a local ISO date. */
export function explicitWorkoutDay(value) {
  const day = String(value ?? '').slice(0, 10);
  return DAY_RE.test(day) ? day : '';
}

/**
 * Local calendar day a workout belongs to.
 * An explicit `day` wins. Otherwise the finish (or start) timestamp is read
 * in the device timezone, the same way diary days are keyed.
 */
export function workoutDay(workout) {
  const explicit = explicitWorkoutDay(workout?.day);
  if (explicit) return explicit;
  const ts = workout?.finishedAt || workout?.startedAt;
  if (!ts) return '';
  return isoFromTs(ts);
}

/**
 * Manual sessions and imported health workouts that fall on `iso`.
 * In-progress work is included when it was started for that day.
 * Live work is first; the rest run earliest to latest.
 */
export function workoutsOnDay(state, iso, healthWorkouts = []) {
  const day = explicitWorkoutDay(iso);
  if (!day) return [];
  const entries = [];
  const active = state?.activeWorkout;
  if (active && workoutDay(active) === day) {
    entries.push({
      kind: 'manual',
      live: true,
      at: active.startedAt || 0,
      workout: active,
    });
  }
  for (const workout of state?.workoutHistory || []) {
    if (workoutDay(workout) !== day) continue;
    entries.push({
      kind: 'manual',
      live: false,
      at: workout.finishedAt || workout.startedAt || 0,
      workout,
    });
  }
  for (const workout of healthWorkouts || []) {
    if (!workout?.finishedAt || isoFromTs(workout.finishedAt) !== day) continue;
    entries.push({
      kind: 'health',
      live: false,
      at: workout.finishedAt,
      workout,
    });
  }
  return entries.sort((a, b) => {
    if (a.live !== b.live) return a.live ? -1 : 1;
    return a.at - b.at;
  });
}

/** Horizontal day swipe: next day when the finger moves left. 0 when it is a scroll. */
export function dateSwipeDelta(dx, dy) {
  const absX = Math.abs(Number(dx) || 0);
  const absY = Math.abs(Number(dy) || 0);
  if (absX < 56 || absX < absY * 1.4) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * True when PostgREST/Postgres says workout_sessions.day is not there yet.
 * Other failures (permissions, network) stay visible.
 */
export function isMissingWorkoutDayColumn(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const message = [error.message, error.details, error.hint].filter(Boolean).join(' ').toLowerCase();
  if (code === '42501' || /permission denied|row-level security|\brls\b|jwt/.test(message)) return false;
  if (!message.includes('workout_sessions') || !/\bday\b/.test(message)) return false;
  if (code === '42703' || code === 'PGRST204' || code === 'PGRST205') return true;
  return /does not exist|schema cache|could not find|undefined column/.test(message);
}
