import { DEFAULT_GOALS } from './storage.js';

export const ONBOARDING_FLOW = [
  { id: 'choice' },
  {
    id: 'name',
    field: 'firstName',
    kind: 'text',
    title: 'What should we call you?',
    hint: 'First name is enough. You can skip this.',
  },
  {
    id: 'age',
    field: 'ageRange',
    title: 'Which age range are you in?',
    options: [
      { id: 'under-30', label: 'Under 30' },
      { id: '30s', label: '30–39' },
      { id: '40s', label: '40–49' },
      { id: '50s', label: '50–59' },
      { id: '60-plus', label: '60 or older' },
    ],
  },
  {
    id: 'goal',
    field: 'goal',
    title: 'What do you most want from movement?',
    options: [
      { id: 'move', label: 'Move more every day' },
      { id: 'strength', label: 'Build strength' },
      { id: 'endurance', label: 'Endurance and cardio' },
      { id: 'mobility', label: 'Mobility and feeling good' },
      { id: 'together', label: 'Consistency with family or friends' },
    ],
  },
  {
    id: 'activity',
    field: 'activity',
    title: 'How active are you right now?',
    options: [
      { id: 'starting', label: 'Just starting' },
      { id: 'some', label: 'Somewhat active' },
      { id: 'regular', label: 'Regularly active' },
    ],
  },
  {
    id: 'days',
    field: 'daysPerWeek',
    title: 'How many days a week feels realistic?',
    options: [
      { id: '2', label: '2' },
      { id: '3', label: '3' },
      { id: '4', label: '4' },
      { id: '5', label: '5' },
      { id: '6', label: '6+' },
    ],
  },
  {
    id: 'length',
    field: 'workoutLength',
    title: 'How long do you want to train?',
    options: [
      { id: '15', label: 'About 15 minutes' },
      { id: '30', label: 'About 30 minutes' },
      { id: '45', label: 'About 45 minutes' },
      { id: '60', label: 'About an hour' },
    ],
  },
  {
    id: 'place',
    field: 'place',
    title: 'Where do you train?',
    options: [
      { id: 'home-bodyweight', label: 'At home, bodyweight' },
      { id: 'home-dumbbells', label: 'At home, with dumbbells' },
      { id: 'gym', label: 'At a gym' },
      { id: 'outdoors', label: 'Outdoors' },
      { id: 'mix', label: 'A mix of those' },
    ],
  },
  {
    id: 'units',
    field: 'units',
    title: 'Which weight units do you use?',
    options: [
      { id: 'lb', label: 'Pounds (lb)' },
      { id: 'kg', label: 'Kilograms (kg)' },
    ],
  },
  { id: 'signup' },
];

const AGE = new Set(['under-30', '30s', '40s', '50s', '60-plus']);
const GOALS = new Set(['move', 'strength', 'endurance', 'mobility', 'together']);
const ACTIVITY = new Set(['starting', 'some', 'regular']);
const DAYS = new Set([2, 3, 4, 5, 6]);
const LENGTHS = new Set(['15', '30', '45', '60']);
const PLACES = new Set(['home-bodyweight', 'home-dumbbells', 'gym', 'outdoors', 'mix']);
const UNITS = new Set(['lb', 'kg']);

export function questionSteps() {
  return ONBOARDING_FLOW.filter((step) => step.field);
}

export function emptyAnswers() {
  return {
    firstName: '',
    ageRange: '',
    goal: '',
    activity: '',
    daysPerWeek: null,
    workoutLength: '',
    place: '',
    units: '',
  };
}

export function cleanFirstName(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function normalizeAnswers(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const days = Number(source.daysPerWeek);
  return {
    firstName: cleanFirstName(source.firstName),
    ageRange: AGE.has(source.ageRange) ? source.ageRange : '',
    goal: GOALS.has(source.goal) ? source.goal : '',
    activity: ACTIVITY.has(source.activity) ? source.activity : '',
    daysPerWeek: DAYS.has(days) ? days : null,
    workoutLength: LENGTHS.has(source.workoutLength) ? source.workoutLength : '',
    place: PLACES.has(source.place) ? source.place : '',
    units: UNITS.has(source.units) ? source.units : '',
  };
}

export function cloneAnswers(raw) {
  return normalizeAnswers(raw);
}

export function normalizeOnboarding(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.status !== 'completed' && raw.status !== 'skipped') return null;
  return {
    status: raw.status,
    answers: normalizeAnswers(raw.answers),
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

export function isOnboardingSettled(raw) {
  return Boolean(normalizeOnboarding(raw));
}

export function buildOnboarding(status, draft, now = Date.now()) {
  return {
    status: status === 'skipped' ? 'skipped' : 'completed',
    answers: normalizeAnswers(draft),
    updatedAt: now,
  };
}

function goalsUntouched(goals) {
  if (!goals || typeof goals !== 'object') return true;
  return Object.keys(DEFAULT_GOALS).every((key) => goals[key] == null || goals[key] === DEFAULT_GOALS[key]);
}

function diaryHasActivity(diary) {
  for (const day of Object.values(diary || {})) {
    if (!day || typeof day !== 'object') continue;
    if (Number(day.water) > 0) return true;
    for (const items of Object.values(day.meals || {})) {
      if (Array.isArray(items) && items.length > 0) return true;
    }
  }
  return false;
}

export function hasPriorActivity(state) {
  if (!state || typeof state !== 'object') return false;
  if (diaryHasActivity(state.diary)) return true;
  if ((state.customFoods || []).length > 0) return true;
  if ((state.customExercises || []).length > 0) return true;
  if ((state.workoutHistory || []).length > 0) return true;
  if ((state.plans || []).length > 0) return true;
  if (state.activeWorkout) return true;
  if (state.lastSets && Object.keys(state.lastSets).length > 0) return true;
  if (state.meta?.userId) return true;
  if (Number(state.meta?.savedAt) > 0) return true;
  if (!goalsUntouched(state.goals)) return true;
  return false;
}

export function onboardingGate(state, { signedIn = false, authReady = true, force = false, latched = false } = {}) {
  if (force) return 'flow';
  if (signedIn) return 'app';
  const settled = isOnboardingSettled(state?.onboarding);
  const prior = hasPriorActivity(state);
  if (latched && !settled) return 'flow';
  if (settled || prior) return 'app';
  if (!authReady) return 'wait';
  return 'flow';
}

export function shouldOfferOnboarding(state, options = {}) {
  return onboardingGate(state, options) === 'flow';
}

function hasAnswers(onboarding) {
  const answers = onboarding?.answers || {};
  return Boolean(
    answers.firstName ||
      answers.ageRange ||
      answers.goal ||
      answers.activity ||
      answers.daysPerWeek ||
      answers.workoutLength ||
      answers.place ||
      answers.units
  );
}

function answerRank(onboarding) {
  if (!onboarding) return 0;
  const answered = hasAnswers(onboarding);
  if (onboarding.status === 'completed' && answered) return 3;
  if (onboarding.status === 'completed' || (onboarding.status === 'skipped' && answered)) return 2;
  if (onboarding.status === 'skipped') return 1;
  return 0;
}

export function mergeOnboarding(local, cloud) {
  const a = normalizeOnboarding(local);
  const b = normalizeOnboarding(cloud);
  if (!a) return b;
  if (!b) return a;
  if (hasAnswers(a) !== hasAnswers(b)) return hasAnswers(a) ? a : b;
  if ((a.updatedAt || 0) !== (b.updatedAt || 0)) return a.updatedAt > b.updatedAt ? a : b;
  return answerRank(a) >= answerRank(b) ? a : b;
}

export function weightUnit(onboarding) {
  return normalizeOnboarding(onboarding)?.answers.units === 'kg' ? 'kg' : 'lb';
}

export function weeklyTarget(onboarding) {
  const days = normalizeOnboarding(onboarding)?.answers.daysPerWeek;
  return days || null;
}

export function homeGreeting(onboarding, hour = new Date().getHours()) {
  const base = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = normalizeOnboarding(onboarding)?.answers.firstName;
  return name ? `${base}, ${name}` : base;
}

export function weekCountLabel(onboarding, activeCount) {
  const target = weeklyTarget(onboarding);
  if (!target) return `${activeCount}/7 days`;
  return `${activeCount} of ${target}`;
}

const GOAL_LINES = {
  move: 'Moving a little more, most days.',
  strength: 'Building strength you can use.',
  endurance: 'Working on endurance and cardio.',
  mobility: 'Aiming for mobility and feeling good.',
  together: 'Keeping a rhythm with family or friends.',
};

const PLAN_LEADS = {
  move: 'A 16-week plan to move a little more.',
  strength: 'A 16-week plan to build strength at home.',
  endurance: 'A 16-week plan with walking and treadmill time.',
  mobility: 'A 16-week plan for mobility and feeling good.',
  together: 'A 16-week plan you can keep up with.',
};

const LENGTH_LINES = {
  '15': 'about 15 minutes',
  '30': 'about 30 minutes',
  '45': 'about 45 minutes',
  '60': 'about an hour',
};

const PLACE_LINES = {
  'home-bodyweight': ' It uses bodyweight moves you can do at home.',
  'home-dumbbells': ' You can use dumbbells when a move calls for them.',
  gym: ' Swap in gym equipment you already use.',
  outdoors: ' Walking time fits days you train outside.',
  mix: ' Mix home moves and time outside.',
};

function savedAnswers(onboarding) {
  const normalized = normalizeOnboarding(onboarding);
  if (!normalized || !hasAnswers(normalized)) return null;
  return normalized.answers;
}

export function homePersonalLine(onboarding) {
  const answers = savedAnswers(onboarding);
  if (!answers?.goal && !answers?.daysPerWeek) return '';
  const goal = GOAL_LINES[answers.goal] || '';
  const days = answers.daysPerWeek
    ? ` About ${answers.daysPerWeek === 6 ? '6 or more' : answers.daysPerWeek} days a week.`
    : '';
  return `${goal}${days}`.trim();
}

export function planSuggestion(onboarding) {
  const answers = savedAnswers(onboarding);
  if (!answers?.goal) return '';
  const lead = PLAN_LEADS[answers.goal];
  if (!lead) return '';
  const length = LENGTH_LINES[answers.workoutLength];
  const lengthBit = length ? ` You mentioned sessions of ${length}.` : '';
  const place = PLACE_LINES[answers.place] || '';
  return `${lead}${lengthBit} The plan repeats three training days and a rest day.${place}`;
}

export function setupSummary(onboarding) {
  const answers = normalizeOnboarding(onboarding)?.answers;
  if (!answers || !hasAnswers({ answers })) return 'Add a name, a weekly target, and pounds or kilograms.';
  const bits = [];
  if (answers.firstName) bits.push(answers.firstName);
  if (answers.daysPerWeek) bits.push(`${answers.daysPerWeek === 6 ? '6+' : answers.daysPerWeek} days a week`);
  if (answers.workoutLength) bits.push(`${answers.workoutLength} min`);
  if (answers.units) bits.push(answers.units);
  return bits.join(' · ') || 'Add a name, a weekly target, and pounds or kilograms.';
}
