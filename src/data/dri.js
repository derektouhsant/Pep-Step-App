import { MICRO_KEYS, emptyMicros } from './nutrients.js';

/**
 * Adult Dietary Reference Intakes.
 * min is RDA or AI. max is the Tolerable Upper Intake Level when one applies to food.
 * Magnesium's UL is for supplements only, so food tracking leaves it unset.
 */
const BASE = {
  fiber: { male: 38, female: 25, max: null },
  vitA: { male: 900, female: 700, max: 3000 },
  b1: { male: 1.2, female: 1.1, max: null },
  b2: { male: 1.3, female: 1.1, max: null },
  b3: { male: 16, female: 14, max: 35 },
  b5: { male: 5, female: 5, max: null },
  b6: { male: 1.3, female: 1.3, max: 100 },
  b12: { male: 2.4, female: 2.4, max: null },
  folate: { male: 400, female: 400, max: 1000 },
  vitC: { male: 90, female: 75, max: 2000 },
  vitD: { male: 15, female: 15, max: 100 },
  vitE: { male: 15, female: 15, max: 1000 },
  vitK: { male: 120, female: 90, max: null },
  calcium: { male: 1000, female: 1000, max: 2500 },
  iron: { male: 8, female: 18, max: 45 },
  magnesium: { male: 420, female: 320, max: null },
  phosphorus: { male: 700, female: 700, max: 4000 },
  potassium: { male: 3400, female: 2600, max: null },
  sodium: { male: 1500, female: 1500, max: 2300 },
  zinc: { male: 11, female: 8, max: 40 },
  copper: { male: 0.9, female: 0.9, max: 10 },
  selenium: { male: 55, female: 55, max: 400 },
  omega3: { male: 1.6, female: 1.1, max: null },
  omega6: { male: 17, female: 12, max: null },
};

export const DEFAULT_DRI_PROFILE = { sex: 'male', age: 30 };

export function profileFromState(state) {
  const answers = state?.onboarding?.answers || {};
  const sex = answers.sex === 'female' ? 'female' : answers.sex === 'male' ? 'male' : DEFAULT_DRI_PROFILE.sex;
  const age = Number(answers.age);
  return {
    sex,
    age: Number.isFinite(age) && age > 0 ? age : DEFAULT_DRI_PROFILE.age,
  };
}

function ageAdjust(id, sex, age, min) {
  if (id === 'fiber') {
    if (age >= 51) return sex === 'female' ? 21 : 30;
    return min;
  }
  if (id === 'b6' && age >= 51) return sex === 'female' ? 1.5 : 1.7;
  if (id === 'vitD' && age >= 70) return 20;
  if (id === 'calcium') {
    if (sex === 'female' && age >= 51) return 1200;
    if (sex === 'male' && age >= 71) return 1200;
    return min;
  }
  if (id === 'iron' && sex === 'female' && age >= 51) return 8;
  if (id === 'magnesium') {
    if (sex === 'male') return age >= 31 ? 420 : 400;
    return age >= 31 ? 320 : 310;
  }
  return min;
}

export function driForNutrient(id, profile = DEFAULT_DRI_PROFILE) {
  const row = BASE[id];
  if (!row) return { min: 0, max: null };
  const sex = profile?.sex === 'female' ? 'female' : 'male';
  const age = Number(profile?.age) > 0 ? Number(profile.age) : DEFAULT_DRI_PROFILE.age;
  const min = ageAdjust(id, sex, age, row[sex]);
  return { min, max: row.max };
}

export function driTargets(profile = DEFAULT_DRI_PROFILE) {
  const out = {};
  for (const key of MICRO_KEYS) out[key] = driForNutrient(key, profile);
  return out;
}

export function emptyTargetOverrides() {
  return {};
}

export function resolveNutrientTarget(id, profile, overrides = {}) {
  const dri = driForNutrient(id, profile);
  const custom = overrides?.[id];
  if (!custom || custom.custom !== true) {
    return { ...dri, custom: false, driMin: dri.min, driMax: dri.max };
  }
  const min = Number(custom.min);
  const maxRaw = custom.max;
  const max = maxRaw == null || maxRaw === '' ? dri.max : Number(maxRaw);
  return {
    min: Number.isFinite(min) && min >= 0 ? min : dri.min,
    max: max == null ? null : Number.isFinite(max) && max >= 0 ? max : dri.max,
    custom: true,
    driMin: dri.min,
    driMax: dri.max,
  };
}

export function resolveAllTargets(profile, overrides = {}) {
  const out = {};
  for (const key of MICRO_KEYS) out[key] = resolveNutrientTarget(key, profile, overrides);
  return out;
}

export function defaultMins(profile = DEFAULT_DRI_PROFILE) {
  const mins = emptyMicros();
  for (const key of MICRO_KEYS) mins[key] = driForNutrient(key, profile).min;
  return mins;
}
