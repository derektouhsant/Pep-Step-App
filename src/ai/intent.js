/** Shared intent shape for the on-device parser and the Edge Function. */

export const REFUSAL_TEXT =
  "PepStep logs meals and movement for longevity and function. It doesn't cover medication, peptides, or dosing, and it doesn't compare weight-loss drugs or make medical claims. Tell me what you ate or how you trained.";

const DRUG =
  /\b(semaglutide|tirzepatide|retatrutide|liraglutide|dulaglutide|ozempic|wegovy|mounjaro|zepbound|rybelsus|saxenda|trulicity|glp-?1|peptides?|bpc-?157|tb-?500|ipamorelin|cjc-?1295|tesamorelin|sermorelin|melanotan|pt-?141|bacteriostatic|reconstitut(?:e|ion|ing)|human growth hormone|\bhgh\b)\b/i;

const DOSING =
  /\b(dosage|dosing|how (?:many|much) (?:mg|mcg|iu|units?)|what (?:dose|dosage)|inject(?:ion|ing)?)\b/i;

const MEDICAL =
  /\b(cures?|treats?|diagnos(?:e|is|ing)|prescri(?:be|ption))\b[^.]{0,48}\b(diabetes|cancer|obesity|disease|depression|pain|illness)\b/i;

const COMPARE =
  /\b(ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|retatrutide).{0,48}\b(vs\.?|versus|better than)\b|\b(vs\.?|versus|better)\b.{0,48}\b(ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|weight-?loss drug)/i;

const WEIGHT_DRUG = /\bweight-?loss (?:drugs?|medications?|shots?|injections?)\b/i;

const MEALS = new Set(['breakfast', 'lunch', 'dinner', 'snacks']);

export function guardText(text) {
  const raw = String(text || '');
  if (!raw.trim()) return null;
  if (DRUG.test(raw) || DOSING.test(raw) || MEDICAL.test(raw) || COMPARE.test(raw) || WEIGHT_DRUG.test(raw)) {
    return refusalIntent();
  }
  return null;
}

export function refusalIntent() {
  return {
    kind: 'refuse',
    intent: 'refuse',
    reply: null,
    refusal: REFUSAL_TEXT,
    meal: null,
    dayOffset: 0,
    userCalorieEstimate: null,
    foods: [],
    workout: null,
  };
}

export function unclearIntent() {
  return {
    kind: 'unclear',
    refusal: null,
    meal: null,
    dayOffset: 0,
    userCalorieEstimate: null,
    foods: [],
    workout: null,
  };
}

function numOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function cleanQuery(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function cleanEstimate(value) {
  if (!value || typeof value !== 'object') return null;
  const calories = numOrNull(value.calories);
  if (calories == null) return null;
  return {
    calories,
    protein: numOrNull(value.protein),
    carbs: numOrNull(value.carbs),
    fat: numOrNull(value.fat),
    fiber: numOrNull(value.fiber),
    sugar: numOrNull(value.sugar),
  };
}

function cleanFood(item) {
  const query = cleanQuery(item?.query);
  if (!query) return null;
  const quantity = numOrNull(item.quantity);
  return {
    query,
    quantity,
    unit: item.unit ? String(item.unit).trim().slice(0, 24) : null,
    ambiguousQuantity: Boolean(item.ambiguousQuantity) || quantity == null,
    estimate: cleanEstimate(item.estimate),
  };
}

function cleanExercise(item) {
  const query = cleanQuery(item?.query);
  if (!query) return null;
  const sets = numOrNull(item.sets);
  const reps = numOrNull(item.reps);
  const weight = numOrNull(item.weight);
  const missing = sets == null && reps == null && weight == null;
  return {
    query,
    sets: sets == null ? null : Math.round(sets),
    reps: reps == null ? null : reps,
    weight,
    unit: item.unit === 'kg' ? 'kg' : weight == null ? null : 'lb',
    ambiguousQuantity: Boolean(item.ambiguousQuantity) || missing,
  };
}

const KIND_FROM = {
  food: 'food',
  log_food: 'food',
  workout: 'workout',
  log_workout: 'workout',
  both: 'both',
  chat: 'chat',
  refuse: 'refuse',
  unclear: 'unclear',
};

export function intentName(kind) {
  if (kind === 'food') return 'log_food';
  if (kind === 'workout') return 'log_workout';
  if (kind === 'both') return 'both';
  if (kind === 'refuse') return 'refuse';
  return 'chat';
}

function cleanReply(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 800) : null;
}

/** Drop anything outside the schema. Nutrition numbers from the model stay optional estimates. */
export function normalizeIntent(raw) {
  if (!raw || typeof raw !== 'object') return unclearIntent();
  const named = KIND_FROM[raw.intent] || KIND_FROM[raw.kind] || 'unclear';
  if (named === 'refuse') return refusalIntent();
  if (named === 'chat' || named === 'unclear') {
    return {
      kind: 'chat',
      intent: 'chat',
      reply: cleanReply(raw.reply),
      refusal: null,
      meal: null,
      dayOffset: 0,
      userCalorieEstimate: null,
      foods: [],
      workout: null,
    };
  }
  const kind = named;
  const meal = MEALS.has(raw.meal) ? raw.meal : null;
  let dayOffset = Number(raw.dayOffset);
  if (dayOffset !== -1 && dayOffset !== 0 && dayOffset !== 1) dayOffset = 0;
  const foods = (Array.isArray(raw.foods) ? raw.foods : []).map(cleanFood).filter(Boolean).slice(0, 8);
  let workout = null;
  if (raw.workout && typeof raw.workout === 'object') {
    const exercises = (Array.isArray(raw.workout.exercises) ? raw.workout.exercises : [])
      .map(cleanExercise)
      .filter(Boolean)
      .slice(0, 8);
    const duration = numOrNull(raw.workout.durationMinutes);
    if (exercises.length || duration) {
      workout = {
        name: cleanQuery(raw.workout.name),
        durationMinutes: duration == null ? null : Math.round(duration),
        exercises,
      };
    }
  }
  if (kind === 'unclear' || (kind !== 'workout' && !foods.length && !workout)) return unclearIntent();
  let nextKind = kind;
  if (foods.length && workout) nextKind = 'both';
  else if (workout && !foods.length) nextKind = 'workout';
  else if (foods.length) nextKind = 'food';
  return {
    kind: nextKind,
    intent: intentName(nextKind),
    reply: null,
    refusal: null,
    meal,
    dayOffset,
    userCalorieEstimate: numOrNull(raw.userCalorieEstimate),
    foods,
    workout,
  };
}

export function mealForHour(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return 'snacks';
  if (h < 11) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h < 21) return 'dinner';
  return 'snacks';
}

/** A guessed total conflicts when it is both 150 kcal and 20% away from the catalog. */
export function calorieConflict(computed, guess) {
  if (guess == null || !(Number(computed) > 0)) return false;
  const diff = Math.abs(Number(guess) - Number(computed));
  return diff >= 150 && diff / Number(computed) >= 0.2;
}
