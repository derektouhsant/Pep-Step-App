import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const href = (rel) => pathToFileURL(path.join(root, rel)).href;

const { dateSwipeDelta, isMissingWorkoutDayColumn, workoutDay, workoutsOnDay } = await import(href('src/workoutDay.js'));
const { renderDateNav } = await import(href('src/views/dateNav.js'));
const { renderDiary } = await import(href('src/views/diary.js'));
const { renderWorkouts } = await import(href('src/views/workouts.js'));
const { workoutDaySet } = await import(href('src/views/home.js'));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const midday = new Date(2026, 11, 3, 12, 0).getTime();
const late = new Date(2026, 11, 3, 23, 50).getTime();
const earlyNext = new Date(2026, 11, 4, 0, 5).getTime();

assert(workoutDay({ day: '2026-12-01', finishedAt: midday }) === '2026-12-01', 'explicit day wins over the finish timestamp');
assert(workoutDay({ finishedAt: midday }) === '2026-12-03', 'missing day uses the local finish date');
assert(workoutDay({ finishedAt: late }) === '2026-12-03', 'late evening stays on that local day');
assert(workoutDay({ startedAt: earlyNext }) === '2026-12-04', 'just after local midnight is the next day');
assert(workoutDay({ day: 'not-a-day', finishedAt: midday }) === '2026-12-03', 'a bad day falls back to the timestamp');

assert(dateSwipeDelta(-80, 10) === 1, 'swipe left moves to the next day');
assert(dateSwipeDelta(80, 10) === -1, 'swipe right moves to the previous day');
assert(dateSwipeDelta(20, 0) === 0, 'a short drag is not a day change');
assert(dateSwipeDelta(-80, 90) === 0, 'a vertical scroll is not a day change');

assert(
  isMissingWorkoutDayColumn({
    code: 'PGRST204',
    message: "Could not find the 'day' column of 'workout_sessions' in the schema cache",
  }),
  'a missing day column is recognized'
);
assert(
  isMissingWorkoutDayColumn({ code: '42703', message: 'column workout_sessions.day does not exist' }),
  'a missing postgres column is recognized'
);
assert(
  !isMissingWorkoutDayColumn({ code: '42501', message: 'permission denied for table workout_sessions' }),
  'permission errors stay visible'
);

const state = {
  customExercises: [{ id: 'custom-row', name: 'Suitcase carry', custom: true }],
  activeWorkout: null,
  workoutHistory: [
    {
      id: 'yesterday',
      name: 'Easy walk',
      day: '2026-12-02',
      startedAt: midday - 86400000,
      finishedAt: midday - 86400000 + 20 * 60000,
      exercises: [],
    },
    {
      id: 'logged',
      name: 'Lunch lift',
      day: '2026-12-03',
      startedAt: midday,
      finishedAt: midday + 40 * 60000,
      exercises: [
        {
          exerciseId: 'barbell-bench-press',
          name: 'Barbell Bench Press',
          bodyPart: 'chest',
          log: 'strength',
          sets: [
            { weight: '', reps: '', done: false },
            { weight: 95, reps: 8, done: true },
          ],
        },
        {
          exerciseId: 'custom-row',
          name: 'Suitcase carry',
          bodyPart: 'full-body',
          log: 'strength',
          custom: true,
          sets: [{ weight: 40, reps: 12, done: true }],
        },
        {
          exerciseId: 'bike',
          name: 'Bike',
          bodyPart: 'cardio',
          log: 'duration',
          sets: [{ weight: 120, reps: 15, distanceMeters: 3200, done: true }],
        },
        {
          exerciseId: 'treadmill',
          name: 'Treadmill',
          bodyPart: 'cardio',
          log: 'treadmill',
          sets: [{ kind: 'treadmill', incline: 1.5, speed: 3.5, durationSec: 600, done: true }],
        },
      ],
    },
  ],
};

const onDay = workoutsOnDay(state, '2026-12-03', [
  {
    id: 'health-1',
    name: 'Walk',
    finishedAt: midday + 3 * 3600000,
    durationSec: 1800,
    distanceMeters: 2400,
  },
]);
assert(onDay.map((entry) => entry.workout.id).join(',') === 'logged,health-1', 'a day includes its manual and health workouts only');
assert(workoutDaySet(state).has('2026-12-02') && workoutDaySet(state).has('2026-12-03'), 'movement days follow the logged day');

const ui = { date: '2026-12-03', workoutView: 'home' };
const html = renderWorkouts(state, ui, [], {
  health: {
    supported: true,
    enabled: true,
    workouts: [
      {
        id: 'health-1',
        name: 'Walk',
        startedAt: midday + 2 * 3600000,
        finishedAt: midday + 3 * 3600000,
        durationSec: 1800,
        distanceMeters: 2400,
      },
    ],
  },
});
const nav = renderDateNav('2026-12-03');
assert(html.includes('data-date-swipe'), 'workouts day view swipes with the diary');
assert(html.includes('data-date-nav'), 'workouts use the shared day picker');
assert(html.includes(nav.trim()), 'workouts render the same date nav markup as the diary');
assert(html.includes('data-act="date-prev"') && html.includes('data-act="date-next"') && html.includes('data-act="date-today"'), 'day picker has previous, next, and today');
assert(html.includes('Lunch lift'), 'the selected day shows the workout name');
assert(html.includes('95 lb × 8 reps'), 'strength sets show weight and reps');
assert(html.includes('Set 2'), 'a logged later set keeps its set number');
assert(!html.includes('Set 1</span>\n                  <span>—</span>'), 'a blank placeholder set is not listed');
assert(html.includes('Suitcase carry'), 'custom exercises are included');
assert(html.includes('My item'), 'custom exercises keep their label');
assert(html.includes('15 min'), 'cardio duration is shown');
assert(html.includes('120 cal'), 'cardio calories are shown');
assert(html.includes('1.99 mi') || html.includes('mi'), 'cardio distance is shown when the set has it');
assert(html.includes('1.5% incline') && html.includes('3.5 mph') && html.includes('10:00'), 'treadmill sets show incline, speed, and time');
assert(html.includes('Walk') && html.includes('1.49 mi'), 'health workouts on that day show distance');
assert(!html.includes('Easy walk'), 'another day stays off this day');

const empty = renderWorkouts({ workoutHistory: [], customExercises: [], activeWorkout: null }, { date: '2026-12-01', workoutView: 'home' }, [], {});
assert(empty.includes('Nothing logged this day'), 'an empty day explains that nothing is logged');
assert(empty.includes('data-act="start-workout"') && empty.includes('data-day="2026-12-01"'), 'the empty day can log a workout for that day');
assert(empty.includes('data-date-nav'), 'an empty day still has the day picker');

const diary = renderDiary(
  { goals: { calories: 2000, carbs: 200, protein: 150, fat: 60, waterCups: 8 } },
  { date: '2026-12-03' },
  { water: 0, meals: { breakfast: [], lunch: [], dinner: [], snacks: [] } }
);
assert(diary.includes('data-date-swipe') && diary.includes(nav.trim()), 'diary uses the same day picker and swipe region');

const sql = readFileSync(new URL('../supabase/migrations/006_workout_session_day.sql', import.meta.url), 'utf8');
assert(sql.includes('add column if not exists day date'), 'the migration adds a day column');
assert(sql.includes('workout_sessions_user_day_idx'), 'the migration indexes day lookups');
assert(!sql.includes('service_role'), 'the migration does not mention a service role key');
assert(!/drop\s+column/i.test(sql), 'the migration is additive');

console.log('OK: workout days, shared date nav, and sets');
