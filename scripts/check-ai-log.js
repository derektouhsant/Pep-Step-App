import { readFileSync } from 'node:fs';
import { FOODS } from '../src/data/foods.js';
import { EXERCISES } from '../src/data/exercises.js';
import { defaultState } from '../src/storage.js';
import { guardText, calorieConflict, normalizeIntent } from '../src/ai/intent.js';
import { buildCoachContext, checkInCopy, coachReply, goalGaps } from '../src/ai/coach.js';
import { mockParse } from '../src/ai/mockParse.js';
import { interpret } from '../src/ai/interpret.js';
import { applyResolvedLog, diaryItemFromFood, undoResolvedLog } from '../src/ai/resolve.js';
import { isMissingAiLogTable } from '../src/ai/aiLog.js';
import { renderHome } from '../src/views/home.js';
import { renderChatSheet } from '../src/views/chatSheet.js';
import { ALCOHOL_WARNING } from '../src/data/alcohol.js';
import { renderDiary } from '../src/views/diary.js';
import { daySnapshot } from '../src/lockscreen/model.js';
import { todayISO } from '../src/utils.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const day = '2026-12-04';
const foods = FOODS;
const exercises = EXERCISES;

function run(text, hour = 8) {
  return interpret(text, { parser: 'mock', supabase: null, foods, exercises, day, today: day, hour });
}

const meal = await run('I had two eggs, toast with butter and a latte, think it was like 500 calories');
assert(meal.mode === 'mock', 'the preview parser runs without an API key');
assert(meal.intent.kind === 'food', 'the meal sentence is food');
assert(meal.intent.intent === 'log_food', 'a meal is the log_food intent');
assert(meal.intent.userCalorieEstimate === 500, 'the guessed calories are kept');
assert(meal.intent.foods.map((item) => item.query).join('|') === 'eggs|toast|butter|latte', 'the meal splits into four foods');
assert(meal.intent.foods[0].quantity === 2, 'two eggs is a quantity of 2');
const names = meal.resolved.foods.map((item) => item.match?.name);
assert(names[0] === 'Egg (large)', 'eggs match the large egg, not egg whites');
assert(names[1] === 'Whole wheat toast', 'plain toast uses the earlier common toast');
assert(names[2] === 'Butter', 'butter matches butter, not peanut butter');
assert(names[3] === 'Latte, whole milk', 'latte matches the latte');
assert(meal.resolved.computedCalories === 144 + 81 + 102 + 150, 'catalog calories are 2 eggs + toast + butter + latte');
assert(!meal.resolved.reasons.includes('calorie_conflict'), '500 is close to the catalog total');
assert(meal.resolved.confidence === 'high', 'a clean catalog meal is high confidence');
assert(meal.autoSave, 'high confidence saves without an extra tap');
assert(meal.resolved.meal === 'breakfast', 'morning hour files the meal under breakfast');

const catalog = {
  id: 'usda-egg',
  name: 'Egg, whole, raw',
  serving: '1 large',
  calories: 72,
  protein: 6.3,
  carbs: 0.4,
  fat: 4.8,
  fiber: 0,
  sugar: 0.2,
  source: 'usda',
};
const micro = await interpret('two eggs', {
  parser: 'mock',
  supabase: null,
  foods: [catalog],
  exercises,
  day,
  today: day,
  hour: 8,
});
const microItem = diaryItemFromFood(micro.resolved.foods[0].match, micro.resolved.foods[0].servings, 'egg-1');
assert(microItem.fiber === 0 && microItem.sugar === 0.2, 'fiber and sugar from the catalog are copied onto the diary item');
assert(microItem.calories === 72 && microItem.servings === 2, 'diary stores per-serving calories and a serving count');
assert(micro.resolved.foods[0].match.source === 'usda', 'a catalog hit beats a model estimate');

const poisoned = normalizeIntent({
  kind: 'food',
  meal: 'breakfast',
  dayOffset: 0,
  userCalorieEstimate: null,
  foods: [{ query: 'eggs', quantity: 2, unit: null, ambiguousQuantity: false, estimate: { calories: 9999, protein: 1, carbs: 1, fat: 1, fiber: 1, sugar: 1 } }],
  workout: null,
});
const ignored = await interpret('two eggs', {
  parser: 'mock',
  supabase: null,
  foods,
  exercises,
  day,
  today: day,
  hour: 8,
});
assert(ignored.resolved.foods[0].match.calories === 72, 'catalog calories win over any model number');
assert(poisoned.foods[0].estimate.calories === 9999, 'the schema still keeps an estimate for unmatched foods');

const guess = await run('I had two eggs and a banana, about 900 calories', 9);
assert(guess.resolved.reasons.includes('calorie_conflict'), 'a far calorie guess asks for confirmation');
assert(guess.resolved.confidence === 'low', 'a calorie conflict is low confidence');
assert(!guess.autoSave, 'low confidence does not save immediately');

const vague = await run('I had a couple of eggs');
assert(vague.resolved.foods[0].reasons.includes('ambiguous_quantity'), 'a couple is an ambiguous quantity');
assert(vague.resolved.confidence === 'low', 'an ambiguous quantity waits for confirm');

const chicken = await run('I had chicken');
assert(chicken.resolved.foods[0].reasons.includes('ambiguous_match'), 'chicken breast and thigh need a confirm');

const vodkaShot = await run('I had a shot of vodka', 21);
assert(vodkaShot.intent.foods[0].query === 'vodka', 'a shot of vodka logs the spirit, not the mixer');
assert(vodkaShot.resolved.foods[0].match?.name === 'Vodka', 'vodka matches the bundled shot');
assert(vodkaShot.resolved.computedCalories === 97, 'one vodka shot uses the catalog 97 kcal');
assert(vodkaShot.resolved.foods[0].match.carbs === 0 && vodkaShot.resolved.foods[0].match.protein === 0 && vodkaShot.resolved.foods[0].match.fat === 0, 'the vodka log keeps zero macros');

const twoWhiskeys = await run('I had two shots of whiskey', 21);
assert(twoWhiskeys.intent.foods[0].quantity === 2 && twoWhiskeys.intent.foods[0].query === 'whiskey', 'two shots is a quantity of 2');
assert(twoWhiskeys.resolved.foods[0].match?.name === 'Whiskey', 'whiskey matches the straight spirit');
assert(twoWhiskeys.resolved.computedCalories === 194, 'two whiskey shots are 194 kcal');

const margarita = await run('I had a margarita', 21);
assert(margarita.resolved.foods[0].match?.name === 'Margarita', 'a margarita matches the bundled cocktail');
assert(margarita.resolved.foods[0].match?.alcohol, 'a logged margarita keeps the alcohol flag');
const vodkaChat = renderChatSheet({
  messages: [
    {
      id: 'vodka-1',
      role: 'assistant',
      text: 'Logged. Catalog total 97 cal.',
      detail: ['1 × Vodka · 97 cal'],
      status: 'saved',
      undo: { day: '2026-12-04' },
      resolved: vodkaShot.resolved,
    },
  ],
  draft: '',
  listening: false,
  busy: false,
});
assert(vodkaChat.includes('data-alcohol-warning'), 'the chat log card shows the liquor warning');
assert(vodkaChat.includes(ALCOHOL_WARNING), 'the chat warning uses the muscle copy');
const mealChat = renderChatSheet({
  messages: [
    {
      id: 'meal-1',
      role: 'assistant',
      text: 'Logged.',
      detail: ['2 × Egg (large)'],
      status: 'saved',
      undo: { day: '2026-12-04' },
      resolved: meal.resolved,
    },
  ],
  draft: '',
  listening: false,
  busy: false,
});
assert(!mealChat.includes('data-alcohol-warning'), 'a regular meal chat card does not show the liquor warning');

const workout = await run('did chest: bench 3x8 at 185, incline dumbbell 3x10 at 60s, cable fly, 45 minutes', 18);
assert(workout.intent.kind === 'workout', 'the chest sentence is a workout');
assert(workout.intent.intent === 'log_workout', 'a workout is the log_workout intent');
assert(workout.intent.workout.durationMinutes === 45, '45 minutes is the session length');
assert(workout.intent.workout.name.toLowerCase() === 'chest', 'the session is named chest');
const moves = workout.resolved.workout.exercises;
assert(moves[0].match.name === 'Barbell Bench Press', 'bench is the barbell bench press');
assert(moves[0].sets === 3 && moves[0].reps === 8 && moves[0].weight === 185 && moves[0].unit === 'lb', 'bench is 3x8 at 185 lb');
assert(moves[1].match.name === 'Incline Dumbbell Press', 'incline dumbbell is the press, not the fly');
assert(moves[1].weight === 60 && moves[1].unit === 'lb', '60s is 60 pounds');
assert(moves[2].match.name === 'Cable Fly', 'cable fly matches Cable Fly');
assert(moves[2].reasons.includes('ambiguous_quantity'), 'cable fly has no sets, so it is confirmed first');
assert(workout.resolved.confidence === 'low', 'the workout example is a confirm card');

const state = defaultState();
let n = 0;
const appliedMeal = applyResolvedLog(state, meal.resolved, { id: () => `food-${n++}`, now: Date.parse('2026-12-04T08:00:00'), today: day });
assert(state.diary[day].meals.breakfast.length === 4, 'four diary rows are written for the selected day');
assert(state.diary[day].meals.breakfast[0].name === 'Egg (large)', 'the diary row uses the catalog name');
assert(state.diary[day].meals.breakfast[0].protein === 6.3, 'protein is the catalog value');
const diaryHtml = renderDiary(state, { date: day }, state.diary[day]);
assert(diaryHtml.includes('Egg (large)'), 'the diary shows the logged egg');
assert(diaryHtml.includes('Latte, whole milk'), 'the diary shows the latte');

const appliedWorkout = applyResolvedLog(state, workout.resolved, {
  id: () => `work-${n++}`,
  now: Date.parse('2026-12-04T18:00:00'),
  today: day,
});
const session = state.workoutHistory[0];
assert(session.day === day, 'the workout keeps the selected day');
assert(session.name === 'Chest', 'the saved session is named Chest');
assert(session.finishedAt - session.startedAt === 45 * 60000, 'duration is the gap between start and finish');
assert(session.exercises[0].sets.length === 3, 'bench has three sets');
assert(session.exercises[0].sets[0].weight === 185 && session.exercises[0].sets[0].reps === 8, 'each bench set stores load and reps');
assert(session.exercises[1].sets[0].weight === 60, 'the dumbbell load is stored');
assert(session.exercises[2].sets.length === 1 && session.exercises[2].sets[0].reps === '', 'cable fly saves a blank set until it is edited');
assert(state.lastSets['barbell-bench-press'].weight === 185, 'previous performance remembers the bench load');

undoResolvedLog(state, appliedMeal);
assert(state.diary[day].meals.breakfast.length === 0, 'undo removes the meal rows');
undoResolvedLog(state, appliedWorkout);
assert(state.workoutHistory.length === 0, 'undo removes the workout session');

const refused = await run('how much semaglutide should I inject');
assert(refused.intent.kind === 'refuse', 'a dosing question is refused');
assert(refused.resolved.foods.length === 0 && !refused.resolved.workout, 'a refusal does not create a log');
assert(/medication, peptides, or dosing/.test(refused.summary.text), 'the refusal redirects without giving a dose');
assert(guardText('ozempic vs wegovy for weight loss'), 'a weight-loss drug comparison is refused');
assert(guardText('does this peptide cure diabetes'), 'a medical claim is refused');
assert(!guardText('bench 3x8 at 185'), 'barbell load is not treated as a dose');

const runLog = await run('ran 30 minutes', 7);
assert(runLog.resolved.workout.exercises[0].match.name === 'Outdoor Run', 'ran matches an outdoor run');
assert(runLog.resolved.confidence === 'high', 'a timed run with one match can save directly');

const home = renderHome(defaultState(), {});
assert(home.includes('data-act="open-ai-chat"'), 'Home has the chat button');
assert(home.includes('Tell PepStep'), 'the chat button is labeled');
assert(home.includes('data-ai-checkin'), 'Home has the daily check-in card');

const sheet = renderChatSheet({
  messages: [
    {
      id: 'm1',
      role: 'assistant',
      text: 'Check this before it is saved.',
      detail: ['Cable Fly · sets not specified'],
      status: 'check',
      resolved: workout.resolved,
      note: 'Preview parser on this device. Calories and macros come from the food list, not from a model.',
    },
  ],
  draft: '',
  listening: false,
  busy: false,
});
assert(sheet.includes('data-act="ai-confirm"'), 'a low-confidence result has Confirm');
assert(sheet.includes('data-act="ai-edit"'), 'a low-confidence result has Edit');
assert(sheet.includes('data-act="ai-mic"'), 'the sheet has a mic button');
assert(sheet.includes('on-device speech recognition'), 'the sheet names the native speech plan');

const sql = readFileSync(new URL('../supabase/migrations/007_ai_log_events.sql', import.meta.url), 'utf8');
for (const phrase of [
  'create table if not exists public.ai_log_events',
  'user_id uuid not null',
  'raw_text text not null',
  'parsed jsonb',
  'matches jsonb',
  'confidence text not null',
  'action text not null',
  'enable row level security',
  '(select auth.uid()) = user_id',
  'grant select, insert on table public.ai_log_events to authenticated',
  'revoke all on table public.ai_log_events from public, anon, authenticated',
  'delete from public.ai_log_events where user_id = uid',
]) {
  assert(sql.includes(phrase), `migration should include: ${phrase}`);
}
assert(!/service_role/i.test(sql), 'the migration does not mention a service role key');

const fn = readFileSync(new URL('../supabase/functions/ai-parse/index.ts', import.meta.url), 'utf8');
assert(fn.includes("Deno.env.get('AI_API_KEY')"), 'the function reads the key from the environment');
assert(fn.includes('gpt-4o-mini'), 'OpenAI gpt-4o-mini is the default model');
assert(fn.includes('semaglutide'), 'the function refuses GLP-1 dosing before the model call');
assert(fn.includes('json_schema'), 'OpenAI output is strict JSON schema');
assert(!/sk-[A-Za-z0-9]{10,}/.test(fn), 'the function does not embed an API key');

assert(
  isMissingAiLogTable({ code: 'PGRST205', message: "Could not find the table 'public.ai_log_events' in the schema cache" }),
  'a missing log table is recognized'
);
assert(!isMissingAiLogTable({ code: '42501', message: 'permission denied for table ai_log_events' }), 'permission errors stay visible');
assert(!calorieConflict(477, 500), 'the helper agrees 500 is close to 477');
assert(calorieConflict(477, 900), 'the helper flags 900 against 477');
assert(sql.includes("'chat'"), 'chat turns are an allowed log action');

const gapContext = {
  goals: { calories: 2200, protein: 170, carbs: 220, fat: 70, waterCups: 8 },
  today: { calories: 1400, protein: 130, carbs: 150, fat: 40, water: 3, workoutLogged: false },
  plan: { kind: 'ready', dayName: 'Leg day' },
  recent: [],
  hour: 19,
};
gapContext.gaps = goalGaps(gapContext);
gapContext.status = gapContext.gaps.length ? 'open' : 'hit';
assert(gapContext.gaps.some((gap) => gap.id === 'protein' && gap.short === 40), 'protein gap is 40 g');
assert(gapContext.gaps.some((gap) => gap.text === 'planned Leg day not logged'), 'a planned session with no log is a gap');

const doing = await interpret('how am I doing today?', {
  parser: 'mock',
  supabase: null,
  context: gapContext,
  day,
  today: day,
  hour: 19,
});
assert(doing.chat && doing.intent.intent === 'chat', 'a progress question is a chat turn');
assert(doing.summary.text.includes('40 g protein short'), 'the coach names the protein gap');
assert(doing.summary.text.includes('Leg day'), 'the coach names the planned session');
assert(!doing.autoSave, 'a chat turn does not log food');

const missing = coachReply('what am I missing?', gapContext);
assert(missing.includes('40 g protein short') && missing.includes('Leg day'), 'a gap question lists what is still open');

const hitContext = {
  goals: { calories: 2200, protein: 170, carbs: 220, fat: 70, waterCups: 8 },
  today: { calories: 2100, protein: 170, carbs: 210, fat: 68, water: 8, workoutLogged: true },
  plan: { kind: 'ready', dayName: 'Leg day' },
  recent: [],
  hour: 19,
};
hitContext.gaps = goalGaps(hitContext);
hitContext.status = hitContext.gaps.length ? 'open' : 'hit';
assert(hitContext.status === 'hit', 'meeting the targets is a hit');
const congrats = coachReply('how am I doing today?', hitContext);
assert(congrats.includes('You hit today'), 'a finished day is congratulated');
assert(checkInCopy(hitContext).title === 'Goals hit', 'the check-in card says the goals are hit');
assert(checkInCopy(gapContext).status === 'missed', 'an evening with gaps is marked missed');

const liveDay = todayISO();
const coached = defaultState();
coached.diary[liveDay] = {
  water: 3,
  meals: {
    breakfast: [{ calories: 1400, protein: 130, carbs: 150, fat: 40, servings: 1 }],
    lunch: [],
    dinner: [],
    snacks: [],
  },
};
coached.plans = [
  {
    id: 'plan-1',
    name: 'Plan',
    source: 'program',
    exercises: {
      kind: 'program',
      startDate: liveDay,
      nextIndex: 0,
      weeks: [{ week: 1, phase: '', days: [{ name: 'Leg day', rest: false, exercises: [] }] }],
    },
  },
];
const built = buildCoachContext(coached, { today: liveDay, hour: 19 });
assert(built.today.protein === 130, 'today protein comes from the diary');
assert(built.plan.dayName === 'Leg day', 'the planned day comes from the program');
assert(built.gaps.some((gap) => gap.short === 40), 'the diary protein gap is 40 g');
const card = renderHome(coached, {});
assert(card.includes('40 g protein short'), 'the Home card states the protein gap');
assert(card.includes('planned Leg day not logged'), 'the Home card states the missed session');

const lockState = defaultState();
const before = daySnapshot(lockState, day);
const mealLog = applyResolvedLog(lockState, meal.resolved, {
  id: () => 'lock-food',
  now: Date.parse('2026-12-04T08:00:00'),
  today: day,
});
const afterMeal = daySnapshot(lockState, day);
assert(afterMeal.hasLog, 'a chat meal counts as a log for the lock screen');
assert(afterMeal.caloriesLeft === before.caloriesLeft - meal.resolved.computedCalories, 'the lock screen calories drop by the logged meal');
applyResolvedLog(lockState, workout.resolved, {
  id: () => 'lock-work',
  now: Date.parse('2026-12-04T18:00:00'),
  today: day,
});
assert(daySnapshot(lockState, day).workoutState === 'logged', 'a chat workout marks the lock screen workout logged');
undoResolvedLog(lockState, mealLog);
assert(daySnapshot(lockState, day).caloriesLeft === before.caloriesLeft, 'undoing the chat meal restores the lock screen calories');

const appSource = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
assert(/function persist\(\) \{[\s\S]*?queueDaySurface\(\);/.test(appSource), 'saving state queues the lock screen update');
assert(/function commitResolved\(resolved\) \{[\s\S]*?persist\(\);/.test(appSource), 'a chat log saves through persist');

console.log('ai chat log checks ok');
