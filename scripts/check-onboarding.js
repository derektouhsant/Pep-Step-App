import { readFileSync } from 'node:fs';
import { mergeStates } from '../src/cloud/merge.js';
import { isMissingOnboardingColumn, loadProfile, profileWriteRow, saveProfile } from '../src/cloud/profile.js';
import {
  buildOnboarding,
  cleanFirstName,
  cloneAnswers,
  homeGreeting,
  homePersonalLine,
  mergeOnboarding,
  normalizeOnboarding,
  onboardingGate,
  planSuggestion,
  setupSummary,
  weeklyTarget,
  weightUnit,
} from '../src/onboarding.js';
import { renderPrivacy } from '../src/privacy.js';
import { clearLocalState, defaultState, loadState, saveState } from '../src/storage.js';
import { renderHome } from '../src/views/home.js';
import { renderMore } from '../src/views/more.js';
import { renderOnboarding } from '../src/views/onboarding.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};

const BANNED = [
  /\bglp\b/i,
  /\bpeptide/i,
  /\bozempic\b/i,
  /\bmedication/i,
  /\bdos(?:e|ing|age)\b/i,
  /weight[\s-]*loss/i,
  /fat[\s-]*loss/i,
  /health[\s-]*condition/i,
  /\bdiagnosis\b/i,
  /\btreatment\b/i,
];

function assertClean(label, text) {
  for (const pattern of BANNED) {
    assert(!pattern.test(text), `${label} should not include ${pattern}`);
  }
}

const sample = {
  firstName: 'Sam',
  ageRange: '40s',
  goal: 'strength',
  activity: 'some',
  daysPerWeek: 4,
  workoutLength: '30',
  place: 'home-bodyweight',
  units: 'kg',
};

const fresh = defaultState();
assert(fresh.onboarding == null, 'a new store has no starter answers');
assert(onboardingGate(fresh, { authReady: false }) === 'wait', 'a new install waits until sign-in state is known');
assert(onboardingGate(fresh, { authReady: true, signedIn: true }) === 'app', 'a signed-in person never sees onboarding');
assert(onboardingGate(fresh, { authReady: true }) === 'flow', 'a ready empty install shows the choice screen');
assert(onboardingGate(fresh, { authReady: true, signedIn: true, force: true }) === 'flow', 'More can still edit answers while signed in');

const withDiary = defaultState();
withDiary.diary = { '2026-11-01': { water: 1, meals: { breakfast: [], lunch: [], dinner: [], snacks: [] } } };
assert(onboardingGate(withDiary, { authReady: true }) === 'app', 'existing diary data skips onboarding');

const savedBefore = defaultState();
savedBefore.meta.savedAt = 100;
assert(onboardingGate(savedBefore, { authReady: true }) === 'app', 'a store saved before this feature skips onboarding');

const done = defaultState();
done.onboarding = buildOnboarding('completed', sample, 50);
assert(onboardingGate(done, { authReady: true }) === 'app', 'completed onboarding is shown only once');
assert(weightUnit(done.onboarding) === 'kg', 'kilograms become the weight unit');
assert(weightUnit(null) === 'lb', 'pounds stay the default unit');
assert(weeklyTarget(done.onboarding) === 4, 'days per week become the weekly target');
assert(homeGreeting(done.onboarding, 20) === 'Good evening, Sam', 'the greeting uses the first name');
assert(homeGreeting(null, 9) === 'Good morning', 'a greeting without a name stays plain');
assert(cleanFirstName('  Sam\n') === 'Sam', 'names are trimmed');
assert(cloneAnswers({ goal: 'nope', daysPerWeek: 9, units: 'stone' }).goal === '', 'unknown answers are dropped');

const older = buildOnboarding('completed', { goal: 'move', daysPerWeek: 2, units: 'lb', firstName: 'Ada' }, 10);
const newer = buildOnboarding('completed', sample, 80);
assert(mergeOnboarding(older, newer).answers.firstName === 'Sam', 'newer answers win');
assert(mergeOnboarding(newer, null).answers.units === 'kg', 'local answers survive an empty profile');
const emptySkip = buildOnboarding('skipped', {}, 999);
assert(mergeOnboarding(emptySkip, older).answers.firstName === 'Ada', 'an empty skip does not wipe saved answers');

const merged = mergeStates({ ...defaultState(), onboarding: older }, { ...defaultState(), onboarding: newer });
assert(merged.onboarding.answers.goal === 'strength', 'state merge keeps starter answers');
assert(merged.customExercises !== undefined, 'state merge still keeps the custom exercise list');

saveState(done);
assert(loadState().onboarding.answers.firstName === 'Sam', 'starter answers round-trip through localStorage');
clearLocalState();
assert(loadState().onboarding == null, 'clear data removes starter answers');

assert(!profileWriteRow('user', defaultState(), 'now').onboarding, 'a profile write omits empty starter answers');
assert(profileWriteRow('user', done, 'now').onboarding.answers.units === 'kg', 'a profile write includes starter answers');

const missing = { code: 'PGRST204', message: "Could not find the 'onboarding' column of 'profiles' in the schema cache" };
assert(isMissingOnboardingColumn(missing), 'a missing onboarding column is recognized');
const writes = [];
await saveProfile(
  {
    from() {
      return {
        upsert: async (payload) => {
          writes.push(payload);
          if (payload.onboarding) return { error: missing };
          return { error: null };
        },
      };
    },
  },
  'user',
  done,
  'now'
);
assert(writes.length === 2 && !writes[1].onboarding, 'sync retries without starter answers when the column is missing');

let selects = 0;
const profile = await loadProfile(
  {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => {
                  selects += 1;
                  if (selects === 1) return { data: null, error: missing };
                  return { data: { goals: { calories: 1800 }, last_sets: {} }, error: null };
                },
              };
            },
          };
        },
      };
    },
  },
  'user'
);
assert(profile.goals.calories === 1800, 'profile load falls back when the onboarding column is missing');

const choice = renderOnboarding({ stepIndex: 0 });
assert(choice.includes('New here?'), 'the first screen offers New here?');
assert(choice.includes('Sign in'), 'the first screen offers Sign in');
assert(choice.includes('data-onboard-step="choice"'), 'the first screen is the choice');
assert(!choice.includes('data-act="onboard-back"'), 'the first screen has no Back button');
assertClean('choice', choice);

const steps = [
  [1, 'name', 'What should we call you?'],
  [2, 'age', 'Which age range are you in?'],
  [3, 'goal', 'Move more every day'],
  [4, 'activity', 'Somewhat active'],
  [5, 'days', '6+'],
  [6, 'length', 'About 30 minutes'],
  [7, 'place', 'At home, bodyweight'],
  [8, 'units', 'Kilograms (kg)'],
];
for (const [index, id, text] of steps) {
  const html = renderOnboarding({ stepIndex: index, draft: sample });
  assert(html.includes(`data-onboard-step="${id}"`), `${id} renders`);
  assert(html.includes(text), `${id} shows ${text}`);
  assert(html.includes('data-act="onboard-back"'), `${id} has Back`);
  assert(html.includes('Skip'), `${id} has Skip`);
  assert(html.includes('role="progressbar"'), `${id} has a progress bar`);
  assertClean(id, html);
}

const signup = renderOnboarding({ stepIndex: 9, privacyHref: '/privacy' });
assert(signup.includes('Create account'), 'the flow ends by creating an account');
assert(signup.includes('Sign in instead'), 'sign up links to sign in');
assert(signup.includes('Use PepStep without an account'), 'an account stays optional');
assert(signup.includes('data-onboard-auth'), 'sign up uses the email magic link');
assertClean('signup', signup);

const signin = renderOnboarding({ panel: 'signin', privacyHref: '/privacy' });
assert(signin.includes('Email me a magic link'), 'Sign in uses the existing magic-link form');
assert(signin.includes('data-onboard-step="signin"'), 'sign in is its own screen');
assertClean('signin', signin);

const home = renderHome({ ...defaultState(), onboarding: buildOnboarding('completed', sample) });
assert(home.includes('Good evening, Sam') || home.includes(', Sam'), 'home greets by name');
assert(home.includes('data-week-target'), 'home shows the weekly target');
assert(home.includes('data-plan-suggestion'), 'home suggests the 16-week plan');
assert(home.includes('kilograms') || home.includes('kg') || planSuggestion(buildOnboarding('completed', sample)), 'plan copy stays available');
assertClean('home', home);
assert(home.includes('4'), 'the weekly target count is visible');

const plain = renderHome(defaultState());
assert(!plain.includes('data-week-target'), 'home without answers keeps the 7-day count');
assert(plain.includes('/7 days'), 'the original week count stays');

const more = renderMore(defaultState(), { authEmail: '' }, { configured: true, status: 'offline', user: null });
assert(more.includes('Edit starter answers'), 'More can edit starter answers');
assert(more.includes(setupSummary(null)), 'More explains an empty setup');
assertClean('more setup', more.slice(more.indexOf('data-training-setup'), more.indexOf('data-training-setup') + 700));

const privacy = renderPrivacy();
assert(privacy.includes('Starter answers'), 'the privacy policy mentions starter answers');
assert(privacy.includes('December 4, 2026'), 'the privacy policy date includes this change');
assert(normalizeOnboarding({ status: 'nope' }) == null, 'unknown status is ignored');

const sql = readFileSync(new URL('../supabase/migrations/003_onboarding.sql', import.meta.url), 'utf8');
assert(sql.includes('add column if not exists onboarding jsonb'), 'the migration adds profiles.onboarding');
assert(!/service_role/i.test(sql), 'the migration does not mention a service role key');

console.log('onboarding checks ok');
