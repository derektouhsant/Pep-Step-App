import { PROGRAM_TEMPLATE } from './data/programTemplate.js';
import { expandTemplate } from './program.js';
import { addDays } from './utils.js';

/**
 * Builds a 16-week program with the existing expandTemplate path.
 * Days per week become a 7-day cycle (training days spread through the week).
 * Session length trims the move list and sets cardio time.
 * Equipment swaps in catalog exercises. Cardio follows the chosen mode.
 * The plan starts on startDate, which the calendar already reads.
 */

const DAY_SLOTS = {
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 2, 4, 6],
  5: [0, 1, 3, 4, 6],
  6: [0, 1, 2, 4, 5, 6],
};

const SESSION_COUNT = { 15: 3, 30: 4, 45: 5, 60: 6, 90: 8 };
const CARDIO_MINUTES = { 15: 5, 30: 10, 45: 15, 60: 20, 90: 30 };

function strengthDays(answers) {
  const equip = answers.equipment || 'home-none';
  const experienced = answers.experience === 'experienced';
  const newbie = answers.experience === 'new' || !answers.experience;
  const home = {
    lower: [
      { id: 'bodyweight-squat' },
      { id: 'glute-bridge', harder: experienced ? { id: 'single-leg-glute-bridge', fromWeek: 5, reps: 8 } : null },
      { id: 'wall-sit', hold: true },
      { id: 'bodyweight-calf-raise' },
      { id: 'sissy-squat' },
      { id: 'donkey-kick' },
      { id: 'frog-pump' },
      { id: 'fire-hydrant' },
    ],
    upper: [
      { id: newbie ? 'incline-push-up' : 'push-up', harder: newbie ? null : null },
      { id: 'bench-dip' },
      { id: 'bird-dog' },
      { id: 'dead-bug' },
      { id: 'plank', hold: true },
      { id: 'inverted-row' },
      { id: 'hollow-hold', hold: true },
      { id: 'side-plank', hold: true },
    ],
    full: [
      { id: 'squat-to-reach' },
      { id: newbie ? 'modified-burpee' : 'burpee' },
      { id: 'side-plank', hold: true },
      { id: 'superman-hold', hold: true },
      { id: 'bodyweight-squat' },
      { id: 'wall-sit', hold: true },
      { id: 'incline-push-up' },
      { id: 'bodyweight-calf-raise' },
    ],
  };
  const weights = {
    lower: [
      { id: 'goblet-squat' },
      { id: 'reverse-lunge' },
      { id: 'dumbbell-hip-thrust' },
      { id: 'bodyweight-calf-raise' },
      { id: 'bodyweight-squat' },
      { id: 'wall-sit', hold: true },
      { id: 'step-up' },
    ],
    upper: [
      { id: 'dumbbell-bench-press' },
      { id: 'one-arm-dumbbell-row' },
      { id: answers.skipMoves?.includes('overhead') ? 'bench-dip' : 'lateral-raise' },
      { id: 'plank', hold: true },
      { id: 'bench-dip' },
      { id: 'inverted-row' },
      { id: 'dead-bug' },
    ],
    full: [
      { id: 'step-up' },
      { id: 'goblet-squat' },
      { id: 'dead-bug' },
      { id: newbie ? 'modified-burpee' : 'burpee' },
      { id: 'reverse-lunge' },
      { id: 'plank', hold: true },
      { id: 'bodyweight-calf-raise' },
      { id: 'wall-sit', hold: true },
    ],
  };
  const gym = {
    lower: [
      { id: experienced ? 'back-squat' : 'goblet-squat' },
      { id: 'romanian-deadlift' },
      { id: 'reverse-lunge' },
      { id: 'leg-press' },
      { id: 'goblet-squat' },
      { id: 'bodyweight-calf-raise' },
      { id: 'wall-sit', hold: true },
    ],
    upper: [
      { id: 'dumbbell-bench-press' },
      { id: 'lat-pulldown' },
      { id: answers.skipMoves?.includes('overhead') ? 'one-arm-dumbbell-row' : 'dumbbell-shoulder-press' },
      { id: 'plank', hold: true },
      { id: 'seated-cable-row' },
      { id: 'bench-dip' },
      { id: 'dead-bug' },
      { id: 'inverted-row' },
    ],
    full: [
      { id: 'goblet-squat' },
      { id: 'step-up' },
      { id: 'seated-cable-row' },
      { id: 'dead-bug' },
      { id: 'reverse-lunge' },
      { id: 'lat-pulldown' },
      { id: 'plank', hold: true },
      { id: 'bodyweight-calf-raise' },
    ],
  };
  const table = equip === 'gym' ? gym : equip === 'home-weights' ? weights : home;
  return {
    lower: clean(table.lower),
    upper: clean(table.upper),
    full: clean(table.full),
  };
}

function clean(list) {
  return list
    .filter(Boolean)
    .map((entry) => {
      const next = { ...entry };
      if (!next.harder) delete next.harder;
      return next;
    });
}

function allowed(entry, skip) {
  const id = entry.id;
  if (skip.has('jumping') && ['burpee', 'modified-burpee', 'jumping-jack', 'jumping-jacks', 'box-jump', 'high-knees'].includes(id)) {
    return false;
  }
  if (skip.has('overhead') && ['pike-push-up', 'dumbbell-shoulder-press', 'overhead-tricep-extension', 'barbell-overhead-press'].includes(id)) {
    return false;
  }
  if (skip.has('floor') && ['plank', 'side-plank', 'dead-bug', 'bird-dog', 'superman-hold', 'glute-bridge', 'single-leg-glute-bridge'].includes(id)) {
    return false;
  }
  if (skip.has('running') && ['outdoor-run', 'treadmill-run', 'sprint-intervals'].includes(id)) return false;
  return true;
}

function cardioEntry(answers, minutes) {
  const skip = new Set(answers.skipMoves || []);
  let cardio = answers.cardio || 'walking';
  if (skip.has('running') && cardio === 'running') cardio = 'walking';
  if (cardio === 'none') return null;
  if (cardio === 'running') return { id: 'outdoor-run', name: 'Run', minutes };
  if (cardio === 'cycling') {
    return { id: answers.equipment === 'outdoors' ? 'cycling-outdoors' : 'stationary-bike', name: 'Bike', minutes };
  }
  if (cardio === 'rowing') return { id: 'rowing-machine', name: 'Row', minutes };
  if (cardio === 'treadmill') return { id: 'treadmill', name: 'Treadmill intervals', style: 'intervals', minutes };
  if (answers.equipment === 'gym' || answers.equipment === 'home-weights') {
    return { id: 'treadmill', name: 'Walk', style: 'easy', minutes };
  }
  return { id: 'hiking', name: 'Walk', minutes };
}

function dayExercises(moves, answers) {
  const skip = new Set((answers.skipMoves || []).filter((id) => id !== 'none'));
  const count = SESSION_COUNT[answers.sessionMinutes] || 4;
  const picked = moves.filter((entry) => allowed(entry, skip)).slice(0, count);
  const fallback = picked.length ? picked : [{ id: 'bodyweight-squat' }];
  const cardio = cardioEntry(answers, CARDIO_MINUTES[answers.sessionMinutes] || 10);
  return cardio ? [...fallback, cardio] : fallback;
}

function cycleFor(answers) {
  const days = Number(answers.planDays) || 3;
  const slots = DAY_SLOTS[days] || DAY_SLOTS[3];
  const library = strengthDays(answers);
  const order = ['lower', 'upper', 'full'];
  const week = Array.from({ length: 7 }, () => ({ name: 'Rest', rest: true }));
  slots.forEach((index, i) => {
    const key = order[i % order.length];
    const title = key === 'lower' ? 'Lower body' : key === 'upper' ? 'Upper body' : 'Full body';
    week[index] = { name: title, exercises: dayExercises(library[key], answers) };
  });
  return week;
}

export function personalizedTemplate(answers) {
  const names = {
    strength: '16-week strength plan',
    endurance: '16-week endurance plan',
    fitness: '16-week fitness plan',
    mobility: '16-week mobility plan',
  };
  const days = Number(answers.planDays) || 3;
  return {
    id: 'onboarding-plan-v1',
    name: names[answers.trainGoal] || '16-week plan',
    level: answers.experience === 'experienced' ? 'Experienced' : answers.experience === 'some' ? 'Some experience' : 'New to training',
    split: `${days} days a week`,
    cycle: cycleFor(answers),
    weekPlan: PROGRAM_TEMPLATE.weekPlan.map((row) => {
      const minutes = CARDIO_MINUTES[Number(answers.sessionMinutes)];
      const extraSet = Number(answers.sessionMinutes) >= 90 && !row.recovery ? 1 : 0;
      return {
        ...row,
        sets: (row.sets || 2) + extraSet,
        cardioMinutes: minutes || row.cardioMinutes,
      };
    }),
  };
}

export function buildPersonalizedPlan(answers, { startDate, id, generation } = {}) {
  return expandTemplate(personalizedTemplate(answers), { startDate, id, generation });
}

function friendlyDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (![y, m, d].every((n) => Number.isFinite(n))) return '';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function previewWeek(plan, startDate) {
  const days = plan?.exercises?.weeks?.[0]?.days || [];
  return days.map((day, index) => ({
    date: startDate ? friendlyDate(addDays(startDate, index)) : '',
    name: day.rest ? 'Rest' : day.name || 'Workout',
    rest: Boolean(day.rest),
    exercises: (day.exercises || []).map((exercise) => exercise.name),
  }));
}
