import { DEFAULT_GOALS } from './storage.js';
import {
  dailyTarget,
  heightCmFromUs,
  kgFromLb,
  lbFromKg,
  maintenanceCalories,
  usFromHeightCm,
} from './tdee.js';

export const ONBOARDING_FLOW = [
  { id: 'choice' },
  { id: 'age' },
  { id: 'sex' },
  { id: 'height' },
  { id: 'weight' },
  { id: 'activity' },
  { id: 'exercise' },
  { id: 'results' },
  { id: 'goal' },
  { id: 'pace' },
  { id: 'target' },
  { id: 'plan-offer' },
  { id: 'train-goal' },
  { id: 'experience' },
  { id: 'plan-days' },
  { id: 'session' },
  { id: 'equipment' },
  { id: 'cardio' },
  { id: 'skip-moves' },
  { id: 'preview' },
  { id: 'signup' },
];

const PROGRESS = [
  'age',
  'sex',
  'height',
  'weight',
  'activity',
  'exercise',
  'results',
  'goal',
  'pace',
  'target',
  'plan-offer',
  'train-goal',
  'experience',
  'plan-days',
  'session',
  'equipment',
  'cardio',
  'skip-moves',
  'preview',
];

export function progressFor(stepId) {
  const index = PROGRESS.indexOf(stepId);
  if (index < 0) return null;
  return { index: index + 1, total: PROGRESS.length, pct: Math.round(((index + 1) / PROGRESS.length) * 100) };
}

export function emptyAnswers() {
  return {
    units: 'us',
    age: null,
    sex: '',
    heightCm: null,
    weightKg: null,
    heightFeet: '',
    heightInches: '',
    heightCmText: '',
    weightText: '',
    activity: '',
    exerciseDays: '',
    goal: '',
    pace: null,
    maintenance: null,
    calorieTarget: null,
    clamped: false,
    wantPlan: '',
    trainGoal: '',
    experience: '',
    planDays: null,
    sessionMinutes: null,
    equipment: '',
    cardio: '',
    skipMoves: [],
  };
}

function numOrNull(value) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeAnswers(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const units = source.units === 'metric' ? 'metric' : 'us';
  const sex = source.sex === 'male' || source.sex === 'female' ? source.sex : '';
  const activity = ['sedentary', 'light', 'moderate', 'very'].includes(source.activity) ? source.activity : '';
  const exerciseDays = ['0-1', '2-3', '4-5', '6-7'].includes(source.exerciseDays) ? source.exerciseDays : '';
  const goal = ['lose', 'maintain', 'gain'].includes(source.goal) ? source.goal : '';
  const pace = numOrNull(source.pace);
  const planDays = numOrNull(source.planDays);
  const sessionMinutes = numOrNull(source.sessionMinutes);
  const skip = Array.isArray(source.skipMoves) ? source.skipMoves.filter((id) => ['jumping', 'running', 'overhead', 'floor', 'none'].includes(id)) : [];
  return {
    units,
    age: numOrNull(source.age),
    sex,
    heightCm: numOrNull(source.heightCm),
    weightKg: numOrNull(source.weightKg),
    heightFeet: source.heightFeet == null ? '' : String(source.heightFeet),
    heightInches: source.heightInches == null ? '' : String(source.heightInches),
    heightCmText: source.heightCmText == null ? '' : String(source.heightCmText),
    weightText: source.weightText == null ? '' : String(source.weightText),
    activity,
    exerciseDays,
    goal,
    pace: pace == null ? null : pace,
    maintenance: numOrNull(source.maintenance),
    calorieTarget: numOrNull(source.calorieTarget),
    clamped: Boolean(source.clamped),
    wantPlan: source.wantPlan === 'yes' || source.wantPlan === 'no' ? source.wantPlan : '',
    trainGoal: ['strength', 'endurance', 'fitness', 'mobility'].includes(source.trainGoal) ? source.trainGoal : '',
    experience: ['new', 'some', 'experienced'].includes(source.experience) ? source.experience : '',
    planDays: planDays >= 2 && planDays <= 6 ? planDays : null,
    sessionMinutes: [15, 30, 45, 60, 90].includes(sessionMinutes) ? sessionMinutes : null,
    equipment: ['home-none', 'home-weights', 'gym', 'outdoors'].includes(source.equipment) ? source.equipment : '',
    cardio: ['walking', 'running', 'cycling', 'rowing', 'treadmill', 'none'].includes(source.cardio) ? source.cardio : '',
    skipMoves: skip.includes('none') ? ['none'] : [...new Set(skip)],
  };
}

export function cloneAnswers(raw) {
  const answers = normalizeAnswers(raw);
  return { ...answers, skipMoves: [...answers.skipMoves] };
}

export function normalizeOnboarding(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.status !== 'completed' && raw.status !== 'skipped') return null;
  return {
    status: raw.status,
    answers: normalizeAnswers(raw.answers),
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

export function isOnboardingSettled(raw) {
  return Boolean(normalizeOnboarding(raw));
}

export function buildOnboarding(status, draft, now = Date.now()) {
  return {
    status: status === 'skipped' ? 'skipped' : 'completed',
    answers: normalizeAnswers(draft),
    updatedAt: now,
  };
}

export function toggleSkipMove(current, id) {
  const set = new Set(current || []);
  if (id === 'none') return set.has('none') ? [] : ['none'];
  set.delete('none');
  if (set.has(id)) set.delete(id);
  else set.add(id);
  return [...set];
}

function goalsUntouched(goals) {
  if (!goals || typeof goals !== 'object') return true;
  return Object.keys(DEFAULT_GOALS).every((key) => goals[key] == null || goals[key] === DEFAULT_GOALS[key]);
}

function diaryHasActivity(diary) {
  for (const day of Object.values(diary || {})) {
    if (!day || typeof day !== 'object') continue;
    if (Number(day.water) > 0) return true;
    for (const items of Object.values(day.meals || {})) {
      if (Array.isArray(items) && items.length > 0) return true;
    }
  }
  return false;
}

export function hasPriorActivity(state) {
  if (!state || typeof state !== 'object') return false;
  if (diaryHasActivity(state.diary)) return true;
  if ((state.customFoods || []).length > 0) return true;
  if ((state.customExercises || []).length > 0) return true;
  if ((state.workoutHistory || []).length > 0) return true;
  if ((state.plans || []).length > 0) return true;
  if (state.activeWorkout) return true;
  if (state.lastSets && Object.keys(state.lastSets).length > 0) return true;
  if (state.meta?.userId) return true;
  if (Number(state.meta?.savedAt) > 0) return true;
  if (!goalsUntouched(state.goals)) return true;
  return false;
}

export function onboardingGate(state, { signedIn = false, authReady = true, force = false, latched = false } = {}) {
  if (force) return 'flow';
  if (signedIn) return 'app';
  const settled = isOnboardingSettled(state?.onboarding);
  const prior = hasPriorActivity(state);
  if (latched && !settled) return 'flow';
  if (settled || prior) return 'app';
  if (!authReady) return 'wait';
  return 'flow';
}

function hasSavedAnswers(onboarding) {
  const answers = onboarding?.answers || {};
  return Boolean(answers.age || answers.sex || answers.calorieTarget || answers.trainGoal || answers.wantPlan);
}

export function mergeOnboarding(local, cloud) {
  const a = normalizeOnboarding(local);
  const b = normalizeOnboarding(cloud);
  if (!a) return b;
  if (!b) return a;
  if (hasSavedAnswers(a) !== hasSavedAnswers(b)) return hasSavedAnswers(a) ? a : b;
  if ((a.updatedAt || 0) !== (b.updatedAt || 0)) return a.updatedAt > b.updatedAt ? a : b;
  return a;
}

export function readHeightCm(answers) {
  if (answers.units === 'metric') {
    const cm = Number(answers.heightCmText);
    return Number.isFinite(cm) && cm > 0 ? cm : null;
  }
  return heightCmFromUs(answers.heightFeet, answers.heightInches);
}

export function readWeightKg(answers) {
  const n = Number(answers.weightText);
  if (!Number.isFinite(n) || n <= 0) return null;
  return answers.units === 'metric' ? n : kgFromLb(n);
}

export function ageError(age) {
  const n = Number(age);
  if (!Number.isInteger(n) || n < 15 || n > 100) return 'Enter an age from 15 to 100.';
  return '';
}

export function heightError(cm) {
  if (cm == null || cm < 120 || cm > 230) return 'Enter a height between about 3 ft 11 in and 7 ft 6 in.';
  return '';
}

export function weightError(kg) {
  if (kg == null || kg < 35 || kg > 320) return 'Enter a weight between about 77 and 700 lb.';
  return '';
}

export function applyBodySize(answers) {
  const next = { ...answers };
  const cm = readHeightCm(next);
  const kg = readWeightKg(next);
  if (cm) next.heightCm = Math.round(cm * 10) / 10;
  if (kg) next.weightKg = Math.round(kg * 10) / 10;
  return next;
}

export function switchUnits(answers, units) {
  const current = applyBodySize(answers);
  const next = { ...current, units: units === 'metric' ? 'metric' : 'us' };
  if (current.heightCm) {
    if (next.units === 'metric') next.heightCmText = String(Math.round(current.heightCm));
    else {
      const us = usFromHeightCm(current.heightCm);
      next.heightFeet = String(us.feet);
      next.heightInches = String(us.inches);
    }
  }
  if (current.weightKg) {
    next.weightText =
      next.units === 'metric' ? String(Math.round(current.weightKg * 10) / 10) : String(Math.round(lbFromKg(current.weightKg)));
  }
  return next;
}

export function computeEstimate(answers) {
  const sized = applyBodySize(answers);
  if (!sized.sex || !sized.age || !sized.heightCm || !sized.weightKg || !sized.activity || !sized.exerciseDays) return null;
  const maintenance = maintenanceCalories({
    sex: sized.sex,
    age: sized.age,
    heightCm: sized.heightCm,
    weightKg: sized.weightKg,
    activity: sized.activity,
    exerciseDays: sized.exerciseDays,
  });
  if (!maintenance) return null;
  const paceUnit = sized.units === 'metric' ? 'kg' : 'lb';
  const goal = sized.goal || 'maintain';
  const result = dailyTarget({
    maintenance,
    sex: sized.sex,
    goal,
    pace: sized.pace,
    paceUnit,
  });
  return { ...result, maintenance };
}

export function withEstimate(answers) {
  const estimate = computeEstimate(answers);
  if (!estimate) return { ...answers };
  return {
    ...answers,
    maintenance: estimate.maintenance,
    calorieTarget: estimate.target,
    clamped: Boolean(estimate.clamped),
  };
}

export function calorieSummary(onboarding, goals) {
  const answers = normalizeOnboarding(onboarding)?.answers;
  const target = answers?.calorieTarget || goals?.calories;
  if (!answers?.maintenance) return `Daily goal ${target} kcal. Recalculate from your age, size, and activity.`;
  return `Daily goal ${answers.calorieTarget} kcal. Maintenance estimate ${answers.maintenance} kcal.`;
}
