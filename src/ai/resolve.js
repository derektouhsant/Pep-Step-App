import { isAlcoholFood } from '../data/alcohol.js';
import { foodWithPortion, loggedFoodName, portionsOf } from '../data/foodSearch.js';
import { addDays } from '../utils.js';
import { calorieConflict, mealForHour } from './intent.js';

const IGNORE = new Set(['cooked', 'raw', 'boiled', 'baked', 'roasted', 'grilled', 'fried', 'shot', 'shots', 'jigger', 'of']);
const EXTRA_PENALTY = new Set([
  'incline',
  'decline',
  'dumbbell',
  'smith',
  'machine',
  'pause',
  'fly',
  'curl',
  'treadmill',
  'seated',
  'standing',
  'close',
  'wide',
  'low',
  'high',
  'reverse',
]);

const LEMMA = {
  ran: 'run',
  jogging: 'jog',
  jogged: 'jog',
  walked: 'walk',
  cycled: 'cycle',
  swam: 'swim',
  rowed: 'row',
  flies: 'fly',
  flys: 'fly',
};

export function singularizeToken(token) {
  const raw = String(token || '').toLowerCase();
  const mapped = LEMMA[raw] || raw;
  if (mapped.length <= 2) return mapped;
  if (mapped.endsWith('ies')) return `${mapped.slice(0, -3)}y`;
  if (/(ches|shes|sses|xes|zes)$/.test(mapped)) return mapped.slice(0, -2);
  if (mapped.endsWith('s') && !mapped.endsWith('ss')) return mapped.slice(0, -1);
  return mapped;
}

export function tokensOf(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^a-z0-9]+/)
    .map(singularizeToken)
    .filter((token) => token.length >= 2 && !IGNORE.has(token));
}

function scoreName(name, query) {
  const q = tokensOf(query);
  const nameTokens = tokensOf(name);
  if (!q.length || !nameTokens.length || !q.every((token) => nameTokens.includes(token))) return null;
  const extra = nameTokens.filter((token) => !q.includes(token));
  let score = 100 - extra.length * 8;
  if (nameTokens[0] === q[0]) score += 12;
  if (!extra.length) score += 16;
  if (q.length === 1 && nameTokens[nameTokens.length - 1] === q[0]) score += 8;
  for (const token of extra) {
    if (EXTRA_PENALTY.has(token)) score -= 14;
  }
  // "Bench 3x8" means a bench press. A bench dip is a different move.
  if (q.length === 1 && q[0] === 'bench') {
    if (nameTokens.includes('press')) score += 20;
    if (nameTokens.includes('dip')) score -= 30;
  }
  return score;
}

function headToken(name) {
  const tokens = tokensOf(name);
  return tokens[tokens.length - 1] || '';
}

export function pickMatch(query, items, nameOf) {
  const ranked = [];
  (items || []).forEach((item, index) => {
    const name = nameOf(item);
    const score = scoreName(name, query);
    if (score == null) return;
    ranked.push({ item, score, index, name });
  });
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  if (!ranked.length) return { item: null, score: null, ambiguous: false, assumed: false };
  const best = ranked[0];
  const second = ranked[1];
  const close = second && best.score - second.score <= 10;
  const head = headToken(query);
  if (close && head && headToken(best.name) === head && headToken(second.name) === head) {
    const pool = ranked.filter((row) => best.score - row.score <= 10 && headToken(row.name) === head);
    pool.sort((a, b) => a.index - b.index);
    return { item: pool[0].item, score: pool[0].score, ambiguous: false, assumed: pool.length > 1 };
  }
  if (close && headToken(best.name) !== head) {
    return { item: best.item, score: best.score, ambiguous: true, assumed: false };
  }
  return { item: best.item, score: best.score, ambiguous: false, assumed: false };
}

function gramPortion(food) {
  const portions = portionsOf(food);
  const hundred = portions.findIndex((portion) => /100\s*g\b/i.test(portion.label || ''));
  if (hundred >= 0) return { index: hundred, grams: 100 };
  const grams = Number(food?.grams);
  if (grams > 0) return { index: 0, grams };
  return null;
}

export function servingsFor(food, item) {
  const quantity = item?.quantity == null ? null : Number(item.quantity);
  const unit = String(item?.unit || '').toLowerCase();
  if (item?.ambiguousQuantity || quantity == null || !(quantity > 0)) {
    return { servings: 1, portionIndex: 0, ambiguous: true };
  }
  if (unit === 'g' || unit === 'gram' || unit === 'grams') {
    const portion = gramPortion(food);
    if (!portion) return { servings: 1, portionIndex: 0, ambiguous: true };
    return { servings: quantity / portion.grams, portionIndex: portion.index, ambiguous: false };
  }
  return { servings: quantity, portionIndex: 0, ambiguous: false };
}

function perServing(food) {
  return {
    foodId: food.id,
    name: loggedFoodName(food),
    serving: food.serving || '1 serving',
    calories: Number(food.calories) || 0,
    protein: Number(food.protein) || 0,
    carbs: Number(food.carbs) || 0,
    fat: Number(food.fat) || 0,
    fiber: food.fiber == null || food.fiber === '' ? null : Number(food.fiber),
    sugar: food.sugar == null || food.sugar === '' ? null : Number(food.sugar),
    source: food.custom ? 'custom' : food.source || 'bundled',
    catalogId: food.id,
    alcohol: isAlcoholFood(food),
  };
}

function estimateMatch(item) {
  const estimate = item.estimate || {};
  return {
    foodId: 'ai-estimate',
    name: item.query,
    serving: '1 serving (estimated)',
    calories: Number(estimate.calories) || 0,
    protein: Number(estimate.protein) || 0,
    carbs: Number(estimate.carbs) || 0,
    fat: Number(estimate.fat) || 0,
    fiber: estimate.fiber == null ? null : Number(estimate.fiber),
    sugar: estimate.sugar == null ? null : Number(estimate.sugar),
    source: 'model-estimate',
    catalogId: null,
  };
}

export function resolveFoodItem(item, candidates) {
  const picked = pickMatch(item.query, candidates, (food) => food?.name);
  const reasons = [];
  if (!picked.item) {
    if (item.estimate && Number(item.estimate.calories) > 0) {
      reasons.push('model_estimate');
      return {
        query: item.query,
        quantity: item.quantity,
        unit: item.unit || null,
        servings: item.quantity == null ? 1 : Number(item.quantity) || 1,
        assumed: false,
        include: true,
        match: estimateMatch(item),
        reasons,
      };
    }
    reasons.push('no_catalog_match');
    return {
      query: item.query,
      quantity: item.quantity,
      unit: item.unit || null,
      servings: 1,
      assumed: false,
      include: false,
      match: null,
      reasons,
    };
  }
  const scaled = servingsFor(picked.item, item);
  const portion = foodWithPortion(picked.item, scaled.portionIndex || 0);
  if (picked.ambiguous) reasons.push('ambiguous_match');
  if (scaled.ambiguous) reasons.push('ambiguous_quantity');
  return {
    query: item.query,
    quantity: item.quantity,
    unit: item.unit || null,
    servings: scaled.servings,
    assumed: picked.assumed,
    include: true,
    match: { ...perServing(portion), score: picked.score },
    reasons,
  };
}

export function resolveExerciseItem(item, exercises) {
  const picked = pickMatch(item.query, exercises, (exercise) => exercise?.name);
  const reasons = [];
  if (!picked.item) {
    reasons.push('no_exercise_match');
    return {
      query: item.query,
      sets: item.sets,
      reps: item.reps,
      weight: item.weight,
      unit: item.unit,
      ambiguousQuantity: Boolean(item.ambiguousQuantity),
      include: false,
      match: null,
      reasons,
    };
  }
  if (item.ambiguousQuantity) reasons.push('ambiguous_quantity');
  return {
    query: item.query,
    sets: item.sets,
    reps: item.reps,
    weight: item.weight,
    unit: item.unit || (item.weight == null ? null : 'lb'),
    ambiguousQuantity: Boolean(item.ambiguousQuantity),
    include: true,
    match: {
      exerciseId: picked.item.id,
      name: picked.item.name,
      bodyPart: picked.item.bodyPart,
      log: picked.item.log || (picked.item.bodyPart === 'cardio' ? 'duration' : 'strength'),
      score: picked.score,
    },
    reasons,
  };
}

function roundServing(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

export function diaryItemFromFood(food, servings, id) {
  const count = roundServing(servings);
  if (!food || !count) return null;
  const item = {
    id,
    foodId: food.foodId || food.id,
    name: food.name,
    serving: food.serving || '1 serving',
    calories: Number(food.calories) || 0,
    carbs: Number(food.carbs) || 0,
    protein: Number(food.protein) || 0,
    fat: Number(food.fat) || 0,
    servings: count,
  };
  if (food.fiber != null && food.fiber !== '') item.fiber = Number(food.fiber) || 0;
  else if (food.micros && food.micros.fiber != null) item.fiber = Number(food.micros.fiber) || 0;
  if (food.sugar != null && food.sugar !== '') item.sugar = Number(food.sugar) || 0;
  if (food.source === 'model-estimate') item.estimated = true;
  if (isAlcoholFood(food)) item.alcohol = true;
  return item;
}

function titleCase(value) {
  const text = String(value || '').trim();
  if (!text) return 'Workout';
  return text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function weightValue(exercise) {
  if (exercise.weight == null || exercise.weight === '') return '';
  if (exercise.unit === 'kg') return `${exercise.weight} kg`;
  return exercise.weight;
}

export function setsForResolved(exercise) {
  const log = exercise.match?.log || 'strength';
  if (log === 'duration' || log === 'treadmill') {
    const minutes = exercise.reps == null ? '' : exercise.reps;
    return [{ weight: '', reps: minutes, done: true }];
  }
  const count = Math.min(20, Math.max(1, Math.round(Number(exercise.sets) || 1)));
  const reps = exercise.reps == null ? '' : exercise.reps;
  const weight = weightValue(exercise);
  return Array.from({ length: count }, () => ({ weight, reps, done: true }));
}

export function buildWorkoutSession(resolved, { id, now, today }) {
  const workout = resolved?.workout;
  if (!workout) return null;
  const exercises = (workout.exercises || []).filter((exercise) => exercise.include && exercise.match);
  if (!exercises.length) return null;
  const minutes = Number(workout.durationMinutes) || 0;
  let finishedAt = now;
  if (resolved.day && today && resolved.day !== today) {
    const [year, month, date] = resolved.day.split('-').map(Number);
    finishedAt = new Date(year, month - 1, date, 12, 0, 0, 0).getTime();
  }
  const startedAt = minutes > 0 ? finishedAt - minutes * 60000 : finishedAt;
  return {
    id,
    name: titleCase(workout.name || exercises[0].match.bodyPart || 'Workout'),
    startedAt,
    finishedAt,
    day: resolved.day,
    exercises: exercises.map((exercise) => ({
      exerciseId: exercise.match.exerciseId,
      name: exercise.match.name,
      bodyPart: exercise.match.bodyPart,
      log: exercise.match.log || 'strength',
      sets: setsForResolved(exercise),
    })),
  };
}

function lineCalories(food) {
  return Math.round((Number(food.match?.calories) || 0) * (Number(food.servings) || 0));
}

export function computedCalories(foods) {
  return (foods || []).filter((food) => food.include && food.match).reduce((sum, food) => sum + lineCalories(food), 0);
}

export function decideConfidence(resolved) {
  const reasons = [];
  for (const food of resolved.foods || []) reasons.push(...(food.reasons || []));
  for (const exercise of resolved.workout?.exercises || []) reasons.push(...(exercise.reasons || []));
  if (calorieConflict(computedCalories(resolved.foods), resolved.userCalorieEstimate)) reasons.push('calorie_conflict');
  const unique = [...new Set(reasons)];
  const savable =
    (resolved.foods || []).some((food) => food.include && food.match) ||
    (resolved.workout?.exercises || []).some((exercise) => exercise.include && exercise.match);
  return { level: unique.length || !savable ? 'low' : 'high', reasons: unique, savable };
}

function foodLine(food) {
  if (!food.match || !food.include) return `${food.query} — not in the catalog, left out`;
  const bits = [`${food.servings} × ${food.match.name}`, `${lineCalories(food)} cal`];
  if (food.match.fiber != null) bits.push(`fiber ${Math.round(food.match.fiber * food.servings * 10) / 10}g`);
  if (food.match.sugar != null) bits.push(`sugar ${Math.round(food.match.sugar * food.servings * 10) / 10}g`);
  if (food.match.source === 'model-estimate') bits.push('estimated, not from the catalog');
  if (food.assumed) bits.push('closest common food');
  if (food.reasons?.includes('ambiguous_match')) bits.push('confirm the match');
  if (food.reasons?.includes('ambiguous_quantity')) bits.push('quantity was unclear');
  return bits.join(' · ');
}

function exerciseLine(exercise) {
  if (!exercise.match || !exercise.include) return `${exercise.query} — not in the exercise list, left out`;
  const bits = [exercise.match.name];
  if (exercise.sets != null && exercise.reps != null) bits.push(`${exercise.sets}×${exercise.reps}`);
  else if (exercise.sets != null) bits.push(`${exercise.sets} sets`);
  else if (exercise.reps != null && exercise.match.log !== 'strength') bits.push(`${exercise.reps} min`);
  if (exercise.weight != null) bits.push(`${exercise.weight} ${exercise.unit === 'kg' ? 'kg' : 'lb'}`);
  if (exercise.ambiguousQuantity) bits.push('sets not specified');
  return bits.join(' · ');
}

export function summarize(resolved) {
  if (resolved.intentKind === 'refuse') {
    return { text: resolved.refusal, lines: [], note: '' };
  }
  if (resolved.intentKind === 'unclear' || !resolved.savable) {
    return {
      text: "I couldn't turn that into a meal or a workout. Try “two eggs and a latte” or “bench 3x8 at 185”.",
      lines: [],
      note: '',
    };
  }
  const lines = [];
  for (const food of resolved.foods || []) lines.push(foodLine(food));
  for (const exercise of resolved.workout?.exercises || []) lines.push(exerciseLine(exercise));
  const total = computedCalories(resolved.foods);
  let text = resolved.confidence === 'high' ? 'Logged.' : 'Check this before it is saved.';
  if (total > 0) {
    text += ` Catalog total ${total} cal.`;
    if (resolved.userCalorieEstimate != null) {
      text += resolved.reasons.includes('calorie_conflict')
        ? ` You guessed ${resolved.userCalorieEstimate}, which is far from that total.`
        : ` You guessed ${resolved.userCalorieEstimate}.`;
    }
  }
  if (resolved.workout?.durationMinutes) text += ` ${resolved.workout.durationMinutes} min.`;
  const note =
    resolved.mode === 'llm'
      ? 'Parsed on the server. Calories and macros come from the catalog.'
      : 'Preview parser on this device. Calories and macros come from the food list, not from a model.';
  return { text, lines, note };
}

export async function resolveIntent(intent, { foods, candidatesFor, exercises, day, hour, today }) {
  const baseDay = day || today;
  const offset = Number(intent.dayOffset) || 0;
  const resolvedDay = offset ? addDays(baseDay, offset) : baseDay;
  const meal = intent.meal || mealForHour(hour);
  const resolvedFoods = [];
  for (const item of intent.foods || []) {
    const candidates = candidatesFor ? await candidatesFor(item.query) : foods || [];
    resolvedFoods.push(resolveFoodItem(item, candidates));
  }
  const workout = intent.workout
    ? {
        name: intent.workout.name || '',
        durationMinutes: intent.workout.durationMinutes,
        exercises: (intent.workout.exercises || []).map((item) => resolveExerciseItem(item, exercises)),
      }
    : null;
  const draft = {
    day: resolvedDay,
    meal: intent.kind === 'workout' ? null : meal,
    foods: intent.kind === 'workout' ? [] : resolvedFoods,
    workout: intent.kind === 'food' ? null : workout,
    userCalorieEstimate: intent.userCalorieEstimate,
  };
  const confidence = decideConfidence(draft);
  return {
    ...draft,
    intentKind: intent.kind,
    refusal: intent.refusal,
    confidence: confidence.level,
    reasons: confidence.reasons,
    savable: confidence.savable,
    computedCalories: computedCalories(draft.foods),
  };
}

function ensureDay(state, iso) {
  if (!state.diary) state.diary = {};
  if (!state.diary[iso]) state.diary[iso] = { meals: { breakfast: [], lunch: [], dinner: [], snacks: [] }, water: 0 };
  const day = state.diary[iso];
  if (!day.meals) day.meals = { breakfast: [], lunch: [], dinner: [], snacks: [] };
  for (const meal of ['breakfast', 'lunch', 'dinner', 'snacks']) {
    if (!Array.isArray(day.meals[meal])) day.meals[meal] = [];
  }
  if (typeof day.water !== 'number') day.water = 0;
  return day;
}

export function applyResolvedLog(state, resolved, { id, now, today } = {}) {
  let nextId = 0;
  const makeId = () => (id ? id() : `ai-${now || Date.now()}-${nextId++}`);
  const applied = { day: resolved.day, meal: resolved.meal, foodIds: [], workoutId: null };
  if (resolved.meal) {
    const day = ensureDay(state, resolved.day);
    for (const food of resolved.foods || []) {
      if (!food.include || !food.match) continue;
      const entry = diaryItemFromFood(food.match, food.servings, makeId());
      if (!entry) continue;
      day.meals[resolved.meal].push(entry);
      applied.foodIds.push({ day: resolved.day, meal: resolved.meal, id: entry.id });
    }
  }
  const session = buildWorkoutSession(resolved, { id: makeId(), now: now || Date.now(), today: today || resolved.day });
  if (session) {
    state.workoutHistory = [session, ...(state.workoutHistory || [])].slice(0, 50);
    if (!state.lastSets) state.lastSets = {};
    for (const exercise of session.exercises) {
      const last = [...(exercise.sets || [])].reverse().find((set) => set.weight !== '' || set.reps !== '');
      if (!last) continue;
      state.lastSets[exercise.exerciseId] = {
        weight: last.weight,
        reps: last.reps,
        date: session.day,
      };
    }
    applied.workoutId = session.id;
  }
  return applied;
}

export function undoResolvedLog(state, applied) {
  if (!applied) return;
  for (const food of applied.foodIds || []) {
    const list = state.diary?.[food.day]?.meals?.[food.meal];
    if (!list) continue;
    state.diary[food.day].meals[food.meal] = list.filter((item) => item.id !== food.id);
  }
  if (applied.workoutId) {
    state.workoutHistory = (state.workoutHistory || []).filter((workout) => workout.id !== applied.workoutId);
  }
}

export function matchSnapshot(resolved) {
  return {
    foods: (resolved.foods || []).map((food) => ({
      query: food.query,
      foodId: food.match?.catalogId || food.match?.foodId || null,
      name: food.match?.name || null,
      servings: food.servings,
      source: food.match?.source || null,
      assumed: Boolean(food.assumed),
      include: Boolean(food.include),
      perServing: food.match
        ? {
            calories: food.match.calories,
            protein: food.match.protein,
            carbs: food.match.carbs,
            fat: food.match.fat,
            fiber: food.match.fiber,
            sugar: food.match.sugar,
          }
        : null,
    })),
    exercises: (resolved.workout?.exercises || []).map((exercise) => ({
      query: exercise.query,
      exerciseId: exercise.match?.exerciseId || null,
      name: exercise.match?.name || null,
      sets: exercise.sets,
      reps: exercise.reps,
      weight: exercise.weight,
      unit: exercise.unit,
      include: Boolean(exercise.include),
    })),
    computedCalories: resolved.computedCalories,
    userCalorieEstimate: resolved.userCalorieEstimate,
    reasons: resolved.reasons || [],
  };
}
