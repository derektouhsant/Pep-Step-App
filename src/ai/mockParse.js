/**
 * Deterministic parser for the preview and for tests.
 * It reads quantities and names only. It never invents calories.
 */

const NUMBER_WORDS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  half: 0.5,
};

const MEAL_WORDS = [
  ['breakfast', 'breakfast'],
  ['lunch', 'lunch'],
  ['dinner', 'dinner'],
  ['snack', 'snacks'],
];

function strip(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pullCalorieEstimate(text) {
  const patterns = [
    /\b(?:think(?:\s+it)?(?:\s+was)?|i think|about|around|roughly|approximately|approx|like)\s+(?:like\s+)?(\d{2,5})\s*(?:k?cal(?:ories)?|cals?)?\b/i,
    /\b(\d{2,5})\s*(?:kcal|calories|cals)\b/i,
  ];
  let estimate = null;
  let next = text;
  for (const pattern of patterns) {
    const match = next.match(pattern);
    if (!match) continue;
    estimate = Number(match[1]);
    next = strip(next.replace(match[0], ' '));
    break;
  }
  return { text: next, estimate };
}

function pullDuration(text) {
  const match = text.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?|min)\b/i);
  if (!match) return { text, minutes: null };
  const n = Number(match[1]);
  const minutes = /hour|hr/i.test(match[2]) ? Math.round(n * 60) : Math.round(n);
  return { text: strip(text.replace(match[0], ' ')), minutes };
}

function mealFromText(text) {
  const lower = text.toLowerCase();
  for (const [word, meal] of MEAL_WORDS) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(lower)) return meal;
  }
  return null;
}

function dayOffsetFromText(text) {
  if (/\byesterday\b/i.test(text)) return -1;
  if (/\btomorrow\b/i.test(text)) return 1;
  return 0;
}

function looksLikeWorkout(text) {
  return (
    /\d+\s*x\s*\d+/i.test(text) ||
    /\b\d+\s*sets?\b/i.test(text) ||
    /\b(bench|squat|deadlift|press|curl|pulldown|push-?ups?|pull-?ups?|flye?s?|flies|lunges?|rdl|rows?|ran|run|jogged|walked|cycled|swam|rowed)\b/i.test(
      text
    )
  );
}

function looksLikeFood(text) {
  return /\b(had|ate|eaten|breakfast|lunch|dinner|snack|coffee|latte|eggs?|toast|calories|kcal)\b/i.test(text);
}

function parseFoodChunk(raw) {
  let text = strip(raw).replace(/[.!?]+$/g, '');
  text = text.replace(/^(?:i\s+)?(?:just\s+)?(?:had|ate|have|eaten|for)\s+/i, '');
  text = strip(text);
  if (!text) return null;
  if (/^(?:some|a bit of|a little|a few|a couple of|a couple)\b/i.test(text)) {
    const query = strip(text.replace(/^(?:some|a bit of|a little|a few|a couple of|a couple)\s+/i, ''));
    if (!query) return null;
    return { query, quantity: null, unit: null, ambiguousQuantity: true, estimate: null };
  }
  const match = text.match(
    /^(?:(\d+(?:\.\d+)?)|(a|an|one|two|three|four|five|six|seven|eight|nine|ten|half))(?:\s+(large|medium|small|slices?|cups?|tbsp|tablespoons?|tsp|teaspoons?|shots?|oz|ounces?|g|grams?|ml))?\s+(.+)$/i
  );
  if (match) {
    const quantity = match[1] ? Number(match[1]) : NUMBER_WORDS[match[2].toLowerCase()];
    const query = strip(match[4].replace(/^(?:of\s+)/i, ''));
    if (!query) return null;
    return {
      query,
      quantity,
      unit: match[3] ? match[3].toLowerCase() : null,
      ambiguousQuantity: false,
      estimate: null,
    };
  }
  return { query: text, quantity: 1, unit: null, ambiguousQuantity: false, estimate: null };
}

function splitFoods(text) {
  const lead = strip(text)
    .replace(/^(?:for\s+(?:breakfast|lunch|dinner|snack)\s+)?/i, '')
    .replace(/^(?:i\s+)?(?:just\s+)?(?:had|ate|have|eaten)\s+/i, '');
  const chunks = [];
  for (const piece of lead.split(/\s*,\s*|\s+and\s+|\s+&\s+/i)) {
    for (const part of piece.split(/\s+with\s+/i)) {
      const item = parseFoodChunk(part);
      if (item) chunks.push(item);
    }
  }
  return chunks;
}

function normalizeWeightUnit(raw) {
  const unit = String(raw || '').toLowerCase();
  if (!unit) return 'lb';
  if (unit === 'kg' || unit === 'kgs' || unit.startsWith('kilogram')) return 'kg';
  return 'lb';
}

function parseExerciseChunk(raw) {
  let text = strip(raw).replace(/[.!?]+$/g, '');
  text = text.replace(/^(?:did|then|finished)\s+/i, '');
  if (!text) return null;
  let weight = null;
  let unit = null;
  const load = text.match(/\bat\s+(\d+(?:\.\d+)?)\s*(lb|lbs|pounds?|kg|kgs|kilograms?|#|s)?\b/i);
  if (load) {
    weight = Number(load[1]);
    unit = normalizeWeightUnit(load[2]);
    text = strip(text.replace(load[0], ' '));
  }
  let sets = null;
  let reps = null;
  const scheme = text.match(/(\d+)\s*x\s*(\d+)/i) || text.match(/(\d+)\s*sets?\s*(?:of\s*)?(\d+)/i);
  if (scheme) {
    sets = Number(scheme[1]);
    reps = Number(scheme[2]);
    text = strip(text.replace(scheme[0], ' '));
  }
  text = strip(text.replace(/^(?:of|for)\s+/i, ''));
  if (!text) return null;
  const missing = sets == null && reps == null && weight == null;
  return {
    query: text,
    sets,
    reps,
    weight,
    unit: weight == null ? null : unit,
    ambiguousQuantity: missing,
  };
}

function parseWorkout(text) {
  const named = text.match(/\b(?:did|trained|finished)\s+([a-z][a-z \-]{1,32}?)\s*:/i);
  let name = '';
  let rest = text;
  if (named) {
    name = strip(named[1]);
    rest = text.slice(text.toLowerCase().indexOf(named[0].toLowerCase()) + named[0].length);
  }
  const { text: withoutDuration, minutes } = pullDuration(rest);
  const exercises = [];
  for (const piece of withoutDuration.split(/\s*,\s*|\s+and\s+/i)) {
    const item = parseExerciseChunk(piece);
    if (!item) continue;
    if (item.ambiguousQuantity && minutes && /^(ran|run|jogged|walked|walk|cycled|swam|rowed)$/i.test(item.query)) {
      item.reps = minutes;
      item.ambiguousQuantity = false;
    }
    exercises.push(item);
  }
  if (!exercises.length && !minutes) return null;
  return {
    name,
    durationMinutes: minutes,
    exercises,
  };
}

function isCoachQuestion(text) {
  if (/\b(i had|i ate|i've had|did|trained|bench|\d+\s*x\s*\d+)\b/i.test(text)) return false;
  return (
    /\b(how am i|how'm i|doing today|what am i missing|missing today|my goals|remind me|on track|check-?in|how's my day|how is my day|what are my goals|targets)\b/i.test(
      text
    ) || /\?\s*$/.test(text)
  );
}

export function mockParse(text) {
  const original = strip(text);
  if (isCoachQuestion(original)) {
    return {
      kind: 'chat',
      intent: 'chat',
      reply: null,
      refusal: null,
      meal: null,
      dayOffset: 0,
      userCalorieEstimate: null,
      foods: [],
      workout: null,
    };
  }
  const dayOffset = dayOffsetFromText(original);
  const meal = mealFromText(original);
  const { text: withoutCalories, estimate } = pullCalorieEstimate(original);
  const food = looksLikeFood(withoutCalories);
  const workout = looksLikeWorkout(withoutCalories);
  const session = workout ? parseWorkout(withoutCalories) : null;
  const foods = (food ? splitFoods(withoutCalories) : []).filter(
    (item) => !/\d+\s*x\s*\d+/.test(item.query) && !/\bat\s+\d+/.test(item.query)
  );
  let kind = 'unclear';
  if (foods.length && session) kind = 'both';
  else if (session) kind = 'workout';
  else if (foods.length) kind = 'food';
  const nextKind = kind === 'unclear' ? 'chat' : kind;
  return {
    kind: nextKind,
    intent: nextKind === 'food' ? 'log_food' : nextKind === 'workout' ? 'log_workout' : nextKind === 'both' ? 'both' : 'chat',
    reply: null,
    refusal: null,
    meal: nextKind === 'chat' ? null : meal,
    dayOffset,
    userCalorieEstimate: nextKind === 'chat' ? null : estimate,
    foods: nextKind === 'workout' || nextKind === 'chat' ? [] : foods,
    workout: nextKind === 'food' || nextKind === 'chat' ? null : session,
  };
}
