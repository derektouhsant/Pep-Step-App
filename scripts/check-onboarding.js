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
import { activityMultiplier, maintenanceCalories, dailyTarget } from '../src/tdee.js';
import { renderMore } from '../src/views/more.js';
import { renderOnboarding } from '../src/views/onboarding.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const BANNED = [/glp/i, /peptide/i, /ozempic/i, /medication/i, /\bdos(?:e|ing|age)\b/i, /weight[\s-]*loss/i, /before\/after/i];

function assertClean(label, text) {
  for (const pattern of BANNED) assert(!pattern.test(text), `${label} includes ${pattern}`);
}

assert(activityMultiplier('sedentary', '0-1') === 1.2, 'desk and little exercise is 1.2');
assert(activityMultiplier('sedentary', '4-5') === 1.55, 'desk plus 4-5 exercise days is 1.55');
assert(activityMultiplier('very', '6-7') === 1.9, 'very active work plus daily exercise caps at 1.9');

const male = { sex: 'male', age: 30, weightKg: 80, heightCm: 180, activity: 'sedentary', exerciseDays: '0-1' };
assert(maintenanceCalories(male) === 2136, `male maintenance should be 2136, got ${maintenanceCalories(male)}`);
const female = { ...male, sex: 'female' };
assert(maintenanceCalories(female) === 1937, `female maintenance should be 1937, got ${maintenanceCalories(female)}`);

const loss = dailyTarget({ maintenance: 2136, sex: 'male', goal: 'lose', pace: 1, paceUnit: 'lb' });
assert(loss.target === 1636 && loss.clamped === false, '1 lb a week subtracts 500 kcal');
const clamped = dailyTarget({ maintenance: 1600, sex: 'female', goal: 'lose', pace: 1, paceUnit: 'lb' });
assert(clamped.target === 1200 && clamped.clamped === true, 'female targets do not go below 1200');
const maleFloor = dailyTarget({ maintenance: 1800, sex: 'male', goal: 'lose', pace: 1, paceUnit: 'lb' });
assert(maleFloor.target === 1500 && maleFloor.clamped === true, 'male targets do not go below 1500');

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
