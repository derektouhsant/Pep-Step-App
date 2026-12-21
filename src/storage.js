import { normalizeCustomExerciseList, normalizeCustomFoodList } from './customItems.js';
import { defaultMicroPrefs, normalizeMicroPrefs } from './micros.js';

const KEY = 'pepstep:v1';

const DEFAULT_GOALS = {
  calories: 2200,
  carbs: 220,
  protein: 170,
  fat: 70,
  waterCups: 8,
};

export { DEFAULT_GOALS };

export function defaultState() {
  return {
    goals: { ...DEFAULT_GOALS },
    diary: {},
    customFoods: [],
    customExercises: [],
    activeWorkout: null,
    workoutHistory: [],
    plans: [],
    lastSets: {},
    onboarding: null,
    microPrefs: defaultMicroPrefs(),
    meta: { userId: null, savedAt: 0 },
  };
}

export function emptyDay() {
  return {
    meals: {
      breakfast: [],
      lunch: [],
      dinner: [],
      snacks: [],
    },
    water: 0,
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      goals: { ...DEFAULT_GOALS, ...(parsed.goals || {}) },
      diary: parsed.diary || {},
      customFoods: normalizeCustomFoodList(parsed.customFoods),
      customExercises: normalizeCustomExerciseList(parsed.customExercises),
      workoutHistory: parsed.workoutHistory || [],
      plans: parsed.plans || [],
      lastSets: parsed.lastSets || {},
      onboarding: parsed.onboarding && typeof parsed.onboarding === 'object' ? parsed.onboarding : null,
      microPrefs: normalizeMicroPrefs(parsed.microPrefs),
      meta: { userId: null, savedAt: 0, ...(parsed.meta || {}) },
    };
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function getDay(state, iso) {
  return state.diary[iso] || emptyDay();
}

export function clearLocalState() {
  localStorage.removeItem(KEY);
}
