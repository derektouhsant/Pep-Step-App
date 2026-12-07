import { activeProgramPlan, resolveToday } from '../program.js';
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

function clipName(text, max = 22) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return '';
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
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

function workoutMinutes(workout, nowMs) {
  const start = Number(workout?.startedAt);
  const end = Number(workout?.finishedAt);
  if (!Number.isFinite(start)) return 0;
  const stop = Number.isFinite(end) ? end : nowMs;
  if (!Number.isFinite(stop) || stop <= start) return 0;
  return Math.max(0, Math.round((stop - start) / 60000));
}

function withMinutes(prefix, minutes) {
  return minutes > 0 ? `${prefix} ${minutes} min` : prefix;
}

export function workoutStatusLine(state, iso, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now();
  const finished = (state?.workoutHistory || []).filter((workout) => workoutDay(workout) === iso);
  const active = state?.activeWorkout && workoutDay(state.activeWorkout) === iso ? state.activeWorkout : null;
  const finishedMinutes = finished.reduce((sum, workout) => sum + workoutMinutes(workout, nowMs), 0);
  const activeMinutes = active ? workoutMinutes({ ...active, finishedAt: nowMs }, nowMs) : 0;
  const slot = activeProgramPlan(state) ? resolveToday(activeProgramPlan(state), iso) : null;
  const scheduled = slot?.scheduledDate || '';
  const trainingToday = slot?.kind === 'ready' && (!scheduled || scheduled <= iso);
  const restToday = slot?.kind === 'rest' && (!scheduled || scheduled === iso);

  if (trainingToday) {
    const name = clipName(slot.dayName || 'Workout');
    if (finished.length) return withMinutes(`${name} ✓`, finishedMinutes);
    if (active) return activeMinutes > 0 ? `${name} · ${activeMinutes} min` : `${name} · in progress`;
    return `${name} · not logged`;
  }

  if (restToday) {
    if (finishedMinutes > 0) return `Rest day · ${finishedMinutes} min`;
    if (active) return activeMinutes > 0 ? `Rest day · ${activeMinutes} min` : 'Rest day · in progress';
    return 'Rest day';
  }

  if (slot?.kind === 'upcoming' && finished.length) {
    const name = clipName(finished[0].programDayName || finished[0].name || 'Workout');
    return withMinutes(`${name} ✓`, finishedMinutes);
  }

  const loggedMinutes = finishedMinutes || activeMinutes;
  if (loggedMinutes > 0) return `Workout: none planned · ${loggedMinutes} min`;
  if (active) return 'Workout: none planned · in progress';
  return 'Workout: none planned';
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
  snapshot.workoutLine = workoutStatusLine(state, iso);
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
