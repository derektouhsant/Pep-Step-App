/**
 * Calorie estimate used by first-launch onboarding and More → Recalculate.
 *
 * BMR is Mifflin-St Jeor:
 *   10*kg + 6.25*cm - 5*age + 5 for male, - 161 for female.
 *
 * TDEE multiplies BMR by a daily-activity base plus an exercise-day add-on.
 * Activity outside workouts: sedentary 1.2, light 1.3, moderate 1.4, very 1.5.
 * Exercise days: 0-1 +0, 2-3 +0.075, 4-5 +0.15, 6-7 +0.225.
 * The sum is capped at 1.725. Only very active work plus 6-7 exercise
 * days reaches that cap.
 * Desk work and no workouts stays 1.2. Desk work plus 4-5 exercise
 * days is 1.35. Moderate daily activity plus 4-5 exercise days is 1.55.
 *
 * A change of about 1 lb a week moves the daily target by 500 kcal.
 * A kilogram pace is converted to pounds first (2.2046226218 lb per kg).
 * Lose targets are never set below 1,200 kcal for female or 1,500 for male.
 */

const ACTIVITY_BASE_THOUSANDTHS = { sedentary: 1200, light: 1300, moderate: 1400, very: 1500 };
const EXERCISE_ADDON_THOUSANDTHS = { '0-1': 0, '2-3': 75, '4-5': 150, '6-7': 225 };
const ACTIVITY_CAP_THOUSANDTHS = 1725;

export const LB_PER_KG = 2.2046226218;
export const CM_PER_IN = 2.54;
export const KCAL_PER_LB_PER_WEEK = 500;

export function activityMultiplier(activity, exerciseDays) {
  const base = ACTIVITY_BASE_THOUSANDTHS[activity];
  const extra = EXERCISE_ADDON_THOUSANDTHS[exerciseDays];
  if (base == null || extra == null) return null;
  return Math.min(ACTIVITY_CAP_THOUSANDTHS, base + extra) / 1000;
}

export function mifflinStJeor({ sex, weightKg, heightCm, age }) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === 'male' ? base + 5 : base - 161;
}

export function maintenanceCalories(inputs) {
  const multiplier = activityMultiplier(inputs.activity, inputs.exerciseDays);
  if (!multiplier) return null;
  const bmr = mifflinStJeor(inputs);
  if (!Number.isFinite(bmr) || bmr <= 0) return null;
  return Math.round(bmr * multiplier);
}

export function calorieFloor(sex) {
  return sex === 'male' ? 1500 : 1200;
}

export function dailyTarget({ maintenance, sex, goal, pace, paceUnit }) {
  const floor = calorieFloor(sex);
  if (!maintenance || goal === 'maintain' || !goal) {
    return { target: maintenance, delta: 0, clamped: false, floor };
  }
  const lbPerWeek = paceUnit === 'kg' ? Number(pace) * LB_PER_KG : Number(pace);
  const delta = Math.round(lbPerWeek * KCAL_PER_LB_PER_WEEK);
  const raw = goal === 'lose' ? maintenance - delta : maintenance + delta;
  if (goal === 'lose' && raw < floor) {
    return { target: floor, delta, clamped: true, floor };
  }
  return { target: raw, delta, clamped: false, floor };
}

export function heightCmFromUs(feet, inches) {
  const total = Number(feet) * 12 + Number(inches);
  if (!Number.isFinite(total) || total <= 0) return null;
  return total * CM_PER_IN;
}

export function usFromHeightCm(cm) {
  const total = Number(cm) / CM_PER_IN;
  if (!Number.isFinite(total) || total <= 0) return { feet: '', inches: '' };
  let feet = Math.floor(total / 12);
  let inches = Math.round(total - feet * 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

export function kgFromLb(lb) {
  const n = Number(lb);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n / LB_PER_KG;
}

export function lbFromKg(kg) {
  const n = Number(kg);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n * LB_PER_KG;
}
