import { readFileSync } from 'node:fs';
import { getExercise } from '../src/data/exercises.js';
import { mergeStates } from '../src/cloud/merge.js';
import { isMissingOnboardingColumn, loadProfile, profileWriteRow, saveProfile } from '../src/cloud/profile.js';
import { calorieSummary, mergeOnboarding, onboardingGate, withEstimate } from '../src/onboarding.js';
import { buildPersonalizedPlan, personalizedTemplate, previewWeek } from '../src/planBuild.js';
import { buildProgramPlan } from '../src/program.js';
import { renderPrivacy } from '../src/privacy.js';
import { defaultState } from '../src/storage.js';
import { friendlyAuthError, validateNewPassword } from '../src/cloud/passwordRules.js';
import {
  activityMultiplier,
  maintenanceCalories,
  dailyTarget,
  heightCmFromUs,
  kgFromLb,
  lbFromKg,
  usFromHeightCm,
  LB_PER_KG,
  CM_PER_IN,
  KCAL_PER_LB_PER_WEEK,
} from '../src/tdee.js';
import { renderMore } from '../src/views/more.js';
import { renderOnboarding } from '../src/views/onboarding.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const BANNED = [/glp/i, /peptide/i, /ozempic/i, /medication/i, /\bdos(?:e|ing|age)\b/i, /weight[\s-]*loss/i, /before\/after/i];

function assertClean(label, text) {
  for (const pattern of BANNED) assert(!pattern.test(text), `${label} includes ${pattern}`);
}

const expectedMultiplier = {
  sedentary: { '0-1': 1.2, '2-3': 1.275, '4-5': 1.35, '6-7': 1.425 },
  light: { '0-1': 1.3, '2-3': 1.375, '4-5': 1.45, '6-7': 1.525 },
  moderate: { '0-1': 1.4, '2-3': 1.475, '4-5': 1.55, '6-7': 1.625 },
  very: { '0-1': 1.5, '2-3': 1.575, '4-5': 1.65, '6-7': 1.725 },
};
let capped = 0;
for (const activity of Object.keys(expectedMultiplier)) {
  for (const days of Object.keys(expectedMultiplier[activity])) {
    const got = activityMultiplier(activity, days);
    assert(got === expectedMultiplier[activity][days], `${activity} ${days} should be ${expectedMultiplier[activity][days]}, got ${got}`);
    if (got === 1.725) capped += 1;
  }
}
assert(capped === 1, 'only very active work plus 6-7 days reaches 1.725');
assert(activityMultiplier('sedentary', '0-1') === 1.2, 'desk and little exercise is 1.2');
assert(activityMultiplier('sedentary', '4-5') === 1.35, 'desk plus 4-5 exercise days is 1.35');
assert(activityMultiplier('moderate', '4-5') === 1.55, 'moderate daily activity plus 4-5 days is 1.55');
assert(activityMultiplier('very', '6-7') === 1.725, 'very active work plus daily exercise caps at 1.725');
assert(activityMultiplier('athlete', '4-5') == null, 'an unknown activity does not invent a multiplier');

const male = { sex: 'male', age: 30, weightKg: 80, heightCm: 180, activity: 'sedentary', exerciseDays: '0-1' };
assert(maintenanceCalories(male) === 2136, `male maintenance should be 2136, got ${maintenanceCalories(male)}`);
const female = { ...male, sex: 'female' };
assert(maintenanceCalories(female) === 1937, `female maintenance should be 1937, got ${maintenanceCalories(female)}`);
const deskTraining = { ...male, exerciseDays: '4-5' };
assert(maintenanceCalories(deskTraining) === 2403, `desk plus 4-5 days should be 2403, got ${maintenanceCalories(deskTraining)}`);

const exampleInputs = {
  sex: 'male',
  age: 22,
  heightCm: heightCmFromUs(5, 10),
  weightKg: kgFromLb(190),
  activity: 'moderate',
  exerciseDays: '4-5',
};
const exampleMaintenance = maintenanceCalories(exampleInputs);
assert(
  exampleMaintenance >= 2850 && exampleMaintenance <= 2950,
  `example maintenance should land near 2,900, got ${exampleMaintenance}`
);
assert(exampleMaintenance === 2896, `example maintenance should be 2896, got ${exampleMaintenance}`);
const exampleSaved = withEstimate({
  units: 'us',
  age: 22,
  sex: 'male',
  heightFeet: '5',
  heightInches: '10',
  weightText: '190',
  activity: 'moderate',
  exerciseDays: '4-5',
  goal: 'maintain',
  maintenance: 3549,
  calorieTarget: 3549,
});
assert(exampleSaved.maintenance === 2896 && exampleSaved.calorieTarget === 2896, 'recalculate replaces the stacked 3,549 estimate');

const activeFemale = withEstimate({
  units: 'us',
  age: 28,
  sex: 'female',
  heightFeet: '5',
  heightInches: '5',
  weightText: '140',
  activity: 'light',
  exerciseDays: '2-3',
  goal: 'lose',
  pace: 0.5,
});
assert(activeFemale.maintenance === 1878, `female maintenance should be 1878, got ${activeFemale.maintenance}`);
assert(activeFemale.calorieTarget === 1628 && activeFemale.clamped === false, 'female 0.5 lb a week target subtracts 250 kcal');

const cappedMale = {
  sex: 'male',
  age: 40,
  heightCm: heightCmFromUs(6, 0),
  weightKg: kgFromLb(200),
  activity: 'very',
  exerciseDays: '6-7',
};
assert(maintenanceCalories(cappedMale) === 3200, `capped male maintenance should be 3200, got ${maintenanceCalories(cappedMale)}`);

assert(CM_PER_IN === 2.54, 'an inch is 2.54 cm');
assert(Math.abs(LB_PER_KG - 1 / 0.45359237) < 1e-10, 'pounds per kilogram matches the international pound');
assert(KCAL_PER_LB_PER_WEEK === 500, 'one pound a week is 500 kcal a day');
assert(heightCmFromUs(5, 10) === 177.8, '5 ft 10 in is 177.8 cm');
const backToUs = usFromHeightCm(177.8);
assert(backToUs.feet === 5 && backToUs.inches === 10, '177.8 cm is 5 ft 10 in');
assert(Math.abs(lbFromKg(kgFromLb(190)) - 190) < 1e-6, 'pounds convert back to the same weight');

const loss = dailyTarget({ maintenance: 2136, sex: 'male', goal: 'lose', pace: 1, paceUnit: 'lb' });
assert(loss.target === 1636 && loss.clamped === false, '1 lb a week subtracts 500 kcal');
const clamped = dailyTarget({ maintenance: 1600, sex: 'female', goal: 'lose', pace: 1, paceUnit: 'lb' });
assert(clamped.target === 1200 && clamped.clamped === true, 'female targets do not go below 1200');
const maleFloor = dailyTarget({ maintenance: 1800, sex: 'male', goal: 'lose', pace: 1, paceUnit: 'lb' });
assert(maleFloor.target === 1500 && maleFloor.clamped === true, 'male targets do not go below 1500');
const gain = dailyTarget({ maintenance: 2136, sex: 'male', goal: 'gain', pace: 1, paceUnit: 'lb' });
assert(gain.target === 2636 && gain.delta === 500 && gain.clamped === false, '1 lb a week adds 500 kcal');
const kgPace = dailyTarget({ maintenance: 2136, sex: 'female', goal: 'lose', pace: 0.5, paceUnit: 'kg' });
const kgDelta = Math.round(0.5 * LB_PER_KG * KCAL_PER_LB_PER_WEEK);
assert(kgPace.delta === 551 && kgPace.delta === kgDelta && kgPace.target === 2136 - kgDelta, 'a kilogram pace converts to pounds before the 500 kcal step');

const answers = {
  units: 'us',
  age: 30,
  sex: 'female',
  heightCm: 180,
  weightKg: 80,
  activity: 'sedentary',
  exerciseDays: '0-1',
  goal: 'lose',
  pace: 0.5,
  wantPlan: 'yes',
  trainGoal: 'strength',
  experience: 'new',
  planDays: 4,
  sessionMinutes: 30,
  equipment: 'home-none',
  cardio: 'walking',
  skipMoves: ['floor'],
};
const estimated = withEstimate(answers);
assert(estimated.calorieTarget > 0, 'answers produce a calorie target');
assert(estimated.maintenance === 1937, 'estimate keeps the maintenance number');

const fresh = defaultState();
assert(onboardingGate(fresh, { authReady: true }) === 'flow', 'a new install sees the start screen');
assert(onboardingGate(fresh, { signedIn: true, authReady: true }) === 'app', 'a signed-in person skips onboarding');
assert(onboardingGate({ ...fresh, meta: { savedAt: 5 } }, { authReady: true }) === 'app', 'existing local data skips onboarding');

const choice = renderOnboarding({ stepIndex: 0 });
assert(choice.includes('New here?') && choice.includes('>Sign in<'), 'start screen has both choices');
assertClean('choice', choice);

for (const [index, id, text] of [
  [1, 'age', 'How old are you?'],
  [2, 'sex', "What's your gender?"],
  [3, 'height', 'lb / ft'],
  [4, 'weight', 'Pounds'],
  [5, 'activity', 'Sedentary'],
  [6, 'exercise', '4–5'],
  [7, 'results', 'Your maintenance calories'],
  [8, 'goal', 'Lose weight'],
  [9, 'pace', '0.5 lb a week'],
  [10, 'target', 'Your daily calorie target'],
  [11, 'plan-offer', 'Not now'],
  [12, 'train-goal', 'Build strength'],
  [13, 'experience', 'New to training'],
  [14, 'plan-days', '>4<'],
  [15, 'session', '30 min'],
  [16, 'equipment', 'Home, no equipment'],
  [17, 'cardio', 'Walking'],
  [18, 'skip-moves', 'Overhead lifts'],
]) {
  const html = renderOnboarding({ stepIndex: index, draft: estimated });
  assert(html.includes(`data-onboard-step="${id}"`), `${id} renders`);
  assert(html.includes(text), `${id} shows ${text}`);
  assertClean(id, html);
}

const template = personalizedTemplate(answers);
for (const day of template.cycle) {
  for (const entry of day.exercises || []) {
    assert(getExercise(entry.id), `missing exercise ${entry.id}`);
    assert(!['plank', 'dead-bug', 'bird-dog', 'glute-bridge'].includes(entry.id), 'floor moves are left out when skipped');
  }
}
const trainingDays = template.cycle.filter((day) => !day.rest);
assert(trainingDays.length === 4, 'four training days are scheduled in the week');
assert(trainingDays.every((day) => day.exercises.some((entry) => entry.id === 'hiking')), 'walking uses a walk from the catalog');

const plan = buildPersonalizedPlan(answers, { startDate: '2026-12-04', id: 'p1', generation: 3 });
assert(plan.exercises.startDate === '2026-12-04', 'the plan starts on the given day');
assert(plan.exercises.weeks.length === 16, 'the existing 16-week builder is used');
assert(previewWeek(plan, '2026-12-04')[0].date === 'Fri, Dec 4', 'the preview uses a friendly date');
const preview = renderOnboarding({ stepIndex: 19, draft: answers, plan, startDate: '2026-12-04' });
assert(preview.includes('Your week') && preview.includes('Fri, Dec 4'), 'preview shows the week');
assert(!preview.includes('2026-12-04'), 'preview does not show an ISO date');
assert(renderOnboarding({ stepIndex: 2 }).includes('>Male<') && !renderOnboarding({ stepIndex: 2 }).includes('calorie formula'), 'gender screen is just the question and two options');
const exampleResults = renderOnboarding({ stepIndex: 7, draft: exampleSaved });
assert(exampleResults.includes('Estimates only, not medical advice.'), 'maintenance screen says the number is an estimate');
assert(exampleResults.includes(`${exampleSaved.maintenance.toLocaleString()} kcal/day`), 'maintenance screen shows the shared estimate');
const exampleTarget = renderOnboarding({ stepIndex: 10, draft: exampleSaved });
assert(exampleTarget.includes('Estimates only, not medical advice.'), 'target screen says the number is an estimate');
assertClean('preview', preview);

const signup = renderOnboarding({ stepIndex: 20 });
assert(signup.includes('Create account') && signup.includes('Sign in instead'), 'sign up comes after the plan');
assertClean('signup', signup);

const untouched = buildProgramPlan({ startDate: '2026-12-04' });
assert(untouched.name === "Vanessa's Women's Workout", 'the one-tap plan is unchanged');

const merged = mergeStates(
  { ...defaultState(), onboarding: { status: 'completed', answers: estimated, updatedAt: 2 } },
  { ...defaultState(), onboarding: null }
);
assert(merged.onboarding.answers.calorieTarget === estimated.calorieTarget, 'calorie answers merge with the profile');
assert(mergeOnboarding(null, merged.onboarding).answers.sex === 'female', 'cloud answers fill an empty device');

assert(!profileWriteRow('u', defaultState(), 't').onboarding, 'empty onboarding is omitted');
const row = profileWriteRow('u', { goals: {}, onboarding: merged.onboarding }, 't');
assert(row.onboarding.answers.maintenance === 1937, 'profile sync includes the estimate');

const missing = { code: 'PGRST204', message: "Could not find the 'onboarding' column of 'profiles' in the schema cache" };
assert(isMissingOnboardingColumn(missing), 'a missing column is recognized');
const writes = [];
await saveProfile(
  { from: () => ({ upsert: async (payload) => { writes.push(payload); return payload.onboarding ? { error: missing } : { error: null }; } }) },
  'u',
  { goals: { calories: estimated.calorieTarget }, onboarding: merged.onboarding },
  't'
);
assert(writes.length === 2 && writes[1].goals.calories === estimated.calorieTarget, 'calorie goal still syncs when the new column is missing');

let selects = 0;
const profile = await loadProfile(
  {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            selects += 1;
            return selects === 1 ? { data: null, error: missing } : { data: { goals: { calories: 1800 }, last_sets: {} }, error: null };
          },
        }),
      }),
    }),
  },
  'u'
);
assert(profile.goals.calories === 1800, 'profile load falls back without the onboarding column');

const more = renderMore(defaultState(), { authEmail: '' }, { configured: false, status: 'unconfigured', user: null });
assert(more.includes('Recalculate') && more.includes('Rebuild my plan'), 'More can recalculate and rebuild');
assert(more.includes('data-act="edit-onboarding"'), 'Recalculate opens the shared calorie flow');
assert(more.includes('Estimates only, not medical advice.'), 'More keeps the estimate disclaimer');
const appSource = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const onboardingSource = readFileSync(new URL('../src/onboarding.js', import.meta.url), 'utf8');
assert(appSource.includes('const next = withEstimate(draft)'), 'saving an estimate uses withEstimate');
assert(appSource.includes("ui.onboardEdit = 'calories'"), 'Recalculate edits the calorie estimate');
assert(appSource.includes("if (ui.onboardEdit === 'calories')"), 'finishing Recalculate saves that estimate');
assert(onboardingSource.includes('maintenanceCalories('), 'withEstimate uses maintenanceCalories');
assert(!appSource.slice(appSource.indexOf('export function init()')).includes('withEstimate'), 'launch leaves a saved calorie goal alone');
assert(renderPrivacy().includes('Calorie estimate'), 'privacy mentions the calorie estimate');
assert(readFileSync(new URL('../supabase/migrations/003_onboarding.sql', import.meta.url), 'utf8').includes('onboarding jsonb'), 'migration adds the profile column');
assert(calorieSummary(merged.onboarding, defaultState().goals).includes('1937'), 'More can show the saved estimate');

const long = buildPersonalizedPlan({ ...answers, sessionMinutes: 90, skipMoves: [] }, { startDate: '2026-12-04', id: 'long', generation: 4 });
const short = buildPersonalizedPlan({ ...answers, sessionMinutes: 30, skipMoves: [] }, { startDate: '2026-12-04', id: 'short', generation: 5 });
const longDay = long.exercises.weeks[0].days.find((day) => !day.rest);
const shortDay = short.exercises.weeks[0].days.find((day) => !day.rest);
assert(longDay.exercises.length > shortDay.exercises.length, 'a 90 minute session includes more exercises');
assert(
  String(longDay.exercises.at(-1).reps) === '30' || longDay.exercises.at(-1).minutes === 30,
  'a 90 minute session uses longer cardio'
);
assert(long.exercises.weeks[8].days.find((day) => !day.rest).exercises[0].sets === 4, 'a 90 minute session adds a set after the base plan');
assert(renderOnboarding({ stepIndex: 15 }).includes('90 min'), 'session length offers 90 minutes');

const signupForm = renderOnboarding({ stepIndex: 20 });
assert(signupForm.includes('Create account') && signupForm.includes('Confirm password') && signupForm.includes('Email me a link'), 'sign up asks for a password and still offers an email link');
assert(!signupForm.includes('magic link'), 'sign up does not say magic link');
const signin = renderOnboarding({ panel: 'signin' });
assert(signin.includes('>Sign in<') && signin.includes('Forgot password?') && signin.includes('Email me a link'), 'sign in uses a password and offers an email link');
const forgot = renderOnboarding({ panel: 'forgot' });
assert(forgot.includes('Forgot password?') && forgot.includes('Send reset email'), 'forgot password can email a reset link');
assert(validateNewPassword('short', 'short') === 'Use at least 8 characters.', 'short passwords are rejected');
assert(validateNewPassword('longenough', 'other') === 'Those passwords do not match.', 'mismatched passwords are rejected');
assert(friendlyAuthError({ message: 'Invalid login credentials' }).includes('not right'), 'a wrong password gets a clear message');
assert(friendlyAuthError({ message: 'User already registered' }).includes('already exists'), 'a duplicate email gets a clear message');

console.log('onboarding checks ok');
