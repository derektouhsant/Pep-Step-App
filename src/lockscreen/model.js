import { dayTotals } from '../views/diary.js';
import { workoutDay } from '../workoutDay.js';

export const PRIMER_BODY = 'Get reminders and see your day on your lock screen';
export const LOCK_MOTTO = 'Longevity is Movement';

const RING_R = 52;
const RING_CIRC = 2 * Math.PI * RING_R;

export function emptyDayPrefs() {
  return { asked: false, enabled: false, choice: '' };
}

export function normalizeDayPrefs(raw) {
  const choice = ['later', 'allow', 'denied', 'off'].includes(raw?.choice) ? raw.choice : '';
  return {
    asked: Boolean(raw?.asked),
    enabled: Boolean(raw?.enabled),
    choice,
  };
}

export function shouldOfferPrimer(prefs) {
  return !normalizeDayPrefs(prefs).asked;
}

export function applyChoice(prefs, choice) {
  const current = normalizeDayPrefs(prefs);
  if (choice === 'later') return { asked: true, enabled: false, choice: 'later' };
  if (choice === 'off') {
    return { asked: true, enabled: false, choice: current.choice === 'denied' ? 'denied' : 'off' };
  }
  return current;
}

export function applyPermissionResult(prefs, osStatus) {
  if (osStatus === 'granted' || osStatus === 'web') {
    return { asked: true, enabled: true, choice: 'allow' };
  }
  if (osStatus === 'denied') return { asked: true, enabled: false, choice: 'denied' };
  return applyChoice(prefs, 'later');
}

/**
 * Existing signed-in users never finish onboarding again, so the primer has to
 * be offered once on launch. Wait until the app screen is up and no sheet is open.
 * 'queue' shows the primer. 'grant' records an already-allowed system prompt.
 * 'skip' stays quiet (denied, or already asked). 'wait' tries again next paint.
 */
export function returningUserPrimer({ asked, osStatus, appScreen, sheetOpen }) {
  if (!appScreen || sheetOpen) return 'wait';
  if (asked) return 'skip';
  if (osStatus === 'prompt') return 'queue';
  if (osStatus === 'granted') return 'grant';
  if (osStatus === 'denied') return 'skip';
  return 'wait';
}

/** Turning the lock-screen switch on asks the system, unless it already said no. */
export function enableLockScreenAction(osStatus) {
  return osStatus === 'denied' ? 'settings' : 'request';
}

function viewDay(state, iso) {
  const raw = state?.diary?.[iso] || {};
  const meals = raw.meals || {};
  return {
    water: Number(raw.water) || 0,
    meals: {
      breakfast: Array.isArray(meals.breakfast) ? meals.breakfast : [],
      lunch: Array.isArray(meals.lunch) ? meals.lunch : [],
      dinner: Array.isArray(meals.dinner) ? meals.dinner : [],
      snacks: Array.isArray(meals.snacks) ? meals.snacks : [],
    },
  };
}

export function dayHasLog(state, iso) {
  if (!iso) return false;
  const meals = state?.diary?.[iso]?.meals || {};
  for (const items of Object.values(meals)) {
    if (Array.isArray(items) && items.length > 0) return true;
  }
  if (workoutDay(state?.activeWorkout) === iso) return true;
  return (state?.workoutHistory || []).some((workout) => workoutDay(workout) === iso);
}

export function formatCount(value) {
  return Math.abs(Math.round(Number(value) || 0)).toLocaleString('en-US');
}

function macroToken(letter, left) {
  return `${letter} ${formatCount(left)}g${left < 0 ? ' over' : ''}`;
}

export function macroLine(snapshot) {
  const parts = [
    macroToken('P', snapshot.proteinLeft),
    macroToken('C', snapshot.carbsLeft),
    macroToken('F', snapshot.fatLeft),
  ];
  const over = snapshot.proteinLeft < 0 || snapshot.carbsLeft < 0 || snapshot.fatLeft < 0;
  return over ? parts.join(' · ') : `${parts.join(' · ')} left`;
}

const WORKOUT_LINES = {
  'not-logged': 'Workout · not logged',
  'not-finished': 'Workout · not finished',
  logged: 'Workout · logged ✓',
};

function setWasLogged(set) {
  if (!set || typeof set !== 'object') return false;
  if (set.done) return true;
  if (set.weight != null && String(set.weight) !== '') return true;
  if (set.reps != null && String(set.reps) !== '') return true;
  if (Number(set.durationSec) > 0) return true;
  return false;
}

function sessionStarted(workout) {
  if (!workout) return false;
  if (workout.startedAt) return true;
  return (workout.exercises || []).some((exercise) => (exercise?.sets || []).some(setWasLogged));
}

export function workoutStatus(state, iso) {
  const finished = (state?.workoutHistory || []).some((workout) => workoutDay(workout) === iso);
  if (finished) return 'logged';
  const active = state?.activeWorkout && workoutDay(state.activeWorkout) === iso ? state.activeWorkout : null;
  if (sessionStarted(active) || (active && (active.exercises || []).some((exercise) => (exercise?.sets || []).some(setWasLogged)))) {
    return 'not-finished';
  }
  return 'not-logged';
}

export function workoutStatusLine(state, iso) {
  return WORKOUT_LINES[workoutStatus(state, iso)];
}

export function daySnapshot(state, iso) {
  const totals = dayTotals(viewDay(state, iso));
  const eaten = Number(totals.calories) || 0;
  const protein = Number(totals.protein) || 0;
  const carbs = Number(totals.carbs) || 0;
  const fat = Number(totals.fat) || 0;
  const calorieGoal = Number(state?.goals?.calories);
  const proteinGoal = Number(state?.goals?.protein);
  const carbsGoal = Number(state?.goals?.carbs);
  const fatGoal = Number(state?.goals?.fat);
  const safeCalorieGoal = Number.isFinite(calorieGoal) ? calorieGoal : 0;
  const safeProteinGoal = Number.isFinite(proteinGoal) ? proteinGoal : 0;
  const safeCarbsGoal = Number.isFinite(carbsGoal) ? carbsGoal : 0;
  const safeFatGoal = Number.isFinite(fatGoal) ? fatGoal : 0;
  const caloriesLeft = Math.round(safeCalorieGoal - eaten);
  const proteinLeft = Math.round(safeProteinGoal - protein);
  const carbsLeft = Math.round(safeCarbsGoal - carbs);
  const fatLeft = Math.round(safeFatGoal - fat);
  const progress = safeCalorieGoal > 0 ? Math.min(1, Math.max(0, eaten / safeCalorieGoal)) : 0;
  const over = caloriesLeft < 0;
  const snapshot = {
    day: iso || '',
    caloriesLeft,
    proteinLeft,
    carbsLeft,
    fatLeft,
    progress,
    over,
    showProtein: safeProteinGoal > 0,
    hasLog: dayHasLog(state, iso),
  };
  snapshot.calorieLine = over ? `${formatCount(caloriesLeft)} over` : `${formatCount(caloriesLeft)} cal left`;
  snapshot.proteinLine = !snapshot.showProtein
    ? ''
    : proteinLeft < 0
      ? `${formatCount(proteinLeft)}g protein over`
      : `${formatCount(proteinLeft)}g protein left`;
  snapshot.macroLine = macroLine(snapshot);
  snapshot.workoutState = workoutStatus(state, iso);
  snapshot.workoutLine = WORKOUT_LINES[snapshot.workoutState];
  snapshot.compactLine = over ? `${formatCount(caloriesLeft)} over` : `${formatCount(caloriesLeft)} left`;
  return snapshot;
}

export function ringGeometry(progress) {
  const pct = Math.min(1, Math.max(0, Number(progress) || 0));
  return {
    r: RING_R,
    circ: RING_CIRC,
    offset: RING_CIRC * (1 - pct),
  };
}

export function nextLocalMidnight(now) {
  const next = new Date(now.getTime());
  next.setHours(24, 0, 0, 0);
  return next;
}

export function msUntilLocalMidnight(now) {
  return Math.max(0, nextLocalMidnight(now).getTime() - now.getTime());
}

export function surfacePayload(snapshot, now = new Date()) {
  return {
    caloriesLeft: snapshot.caloriesLeft,
    proteinLeft: snapshot.proteinLeft,
    progress: snapshot.progress,
    over: snapshot.over,
    day: snapshot.day,
    calorieLine: snapshot.calorieLine,
    proteinLine: snapshot.proteinLine,
    carbsLeft: snapshot.carbsLeft,
    fatLeft: snapshot.fatLeft,
    macroLine: snapshot.macroLine,
    workoutState: snapshot.workoutState,
    workoutLine: snapshot.workoutLine,
    compactLine: snapshot.compactLine,
    dismissAt: nextLocalMidnight(now).getTime(),
  };
}

export function surfaceAction({ enabled, hasLog, running, forceStart, dayChanged }) {
  if (!enabled) return 'end';
  if (dayChanged) return hasLog || forceStart ? 'restart' : 'end';
  if (forceStart || hasLog || running) return 'sync';
  return 'idle';
}
