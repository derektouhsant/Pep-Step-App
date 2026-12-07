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

export function daySnapshot(state, iso) {
  const totals = dayTotals(viewDay(state, iso));
  const eaten = Number(totals.calories) || 0;
  const protein = Number(totals.protein) || 0;
  const calorieGoal = Number(state?.goals?.calories);
  const proteinGoal = Number(state?.goals?.protein);
  const safeCalorieGoal = Number.isFinite(calorieGoal) ? calorieGoal : 0;
  const safeProteinGoal = Number.isFinite(proteinGoal) ? proteinGoal : 0;
  const caloriesLeft = Math.round(safeCalorieGoal - eaten);
  const proteinLeft = Math.round(safeProteinGoal - protein);
  const progress = safeCalorieGoal > 0 ? Math.min(1, Math.max(0, eaten / safeCalorieGoal)) : 0;
  const over = caloriesLeft < 0;
  const snapshot = {
    day: iso || '',
    caloriesLeft,
    proteinLeft,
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
