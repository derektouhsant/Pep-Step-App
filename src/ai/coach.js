import { dayTotals } from '../views/diary.js';
import { getDay } from '../storage.js';
import { activeProgramPlan, resolveToday } from '../program.js';
import { workoutDay } from '../workoutDay.js';
import { addDays } from '../utils.js';

function round(value) {
  return Math.round(Number(value) || 0);
}

function loggedOn(state, day) {
  if (state?.activeWorkout && workoutDay(state.activeWorkout) === day) return true;
  return (state?.workoutHistory || []).some((workout) => workoutDay(workout) === day);
}

/**
 * Compact picture of today for the coach. The numbers are computed here.
 * A model may phrase them. It does not invent them.
 */
export function buildCoachContext(state, { today, hour } = {}) {
  const goals = {
    calories: round(state?.goals?.calories) || 2200,
    protein: round(state?.goals?.protein) || 170,
    carbs: round(state?.goals?.carbs) || 220,
    fat: round(state?.goals?.fat) || 70,
    waterCups: Math.max(1, round(state?.goals?.waterCups) || 8),
  };
  const day = getDay(state, today);
  const totals = dayTotals(day);
  const planSlot = (() => {
    const plan = activeProgramPlan(state);
    if (!plan || !today) return null;
    const slot = resolveToday(plan, today);
    if (!slot) return null;
    return { kind: slot.kind, dayName: slot.dayName || '' };
  })();
  const todayBlock = {
    calories: round(totals.calories),
    protein: round(totals.protein),
    carbs: round(totals.carbs),
    fat: round(totals.fat),
    water: round(day?.water),
    workoutLogged: loggedOn(state, today),
  };
  const recent = [];
  if (today) {
    for (let back = 1; back <= 3; back += 1) {
      const iso = addDays(today, -back);
      const past = dayTotals(getDay(state, iso));
      const calories = round(past.calories);
      const protein = round(past.protein);
      const workout = loggedOn(state, iso);
      if (!calories && !protein && !workout) continue;
      recent.push({ day: iso, calories, protein, workout });
    }
  }
  const context = {
    goals,
    today: todayBlock,
    plan: planSlot,
    recent,
    hour: Number.isFinite(Number(hour)) ? Number(hour) : new Date().getHours(),
    gaps: [],
    status: 'open',
  };
  context.gaps = goalGaps(context);
  context.status = context.gaps.length ? 'open' : 'hit';
  return context;
}

/** Gaps a person can act on. Protein short by 10 g or more, a planned session not logged, and so on. */
export function goalGaps(context) {
  const goals = context?.goals || {};
  const today = context?.today || {};
  const evening = Number(context?.hour) >= 17;
  const gaps = [];
  const proteinShort = round(goals.protein) - round(today.protein);
  if (proteinShort >= 10) gaps.push({ id: 'protein', short: proteinShort, text: `${proteinShort} g protein short` });
  const carbsShort = round(goals.carbs) - round(today.carbs);
  if (carbsShort >= 20) gaps.push({ id: 'carbs', short: carbsShort, text: `${carbsShort} g carbs short` });
  const fatShort = round(goals.fat) - round(today.fat);
  if (fatShort >= 8) gaps.push({ id: 'fat', short: fatShort, text: `${fatShort} g fat short` });
  const calorieGoal = round(goals.calories);
  const calories = round(today.calories);
  if (calorieGoal && calories > calorieGoal * 1.1) {
    gaps.push({ id: 'calories-over', short: calories - calorieGoal, text: `${calories - calorieGoal} cal over today's target` });
  } else if (evening && calorieGoal && calories < calorieGoal * 0.85) {
    gaps.push({ id: 'calories', short: calorieGoal - calories, text: `${calorieGoal - calories} cal still open` });
  }
  if (evening && round(today.water) < round(goals.waterCups)) {
    const short = round(goals.waterCups) - round(today.water);
    gaps.push({ id: 'water', short, text: `${short} cup${short === 1 ? '' : 's'} of water still open` });
  }
  const plan = context?.plan;
  if (plan?.kind === 'ready' && plan.dayName && !today.workoutLogged) {
    gaps.push({ id: 'workout', short: null, text: `planned ${plan.dayName} not logged` });
  }
  return gaps;
}

function goalLine(context) {
  const goals = context.goals;
  return `Today's targets are ${goals.calories} calories, ${goals.protein} g protein, ${goals.carbs} g carbs, ${goals.fat} g fat, and ${goals.waterCups} cups of water.`;
}

function progressLine(context) {
  const today = context.today;
  const goals = context.goals;
  return `So far: ${today.calories} of ${goals.calories} cal, ${today.protein} of ${goals.protein} g protein, ${today.carbs} of ${goals.carbs} g carbs, ${today.fat} of ${goals.fat} g fat, water ${today.water} of ${goals.waterCups}.`;
}

function planLine(context) {
  const plan = context.plan;
  if (!plan?.dayName) return '';
  if (plan.kind === 'rest') return `Today is a rest day in the plan (${plan.dayName}).`;
  if (plan.kind === 'ready' && context.today.workoutLogged) return `${plan.dayName} is logged.`;
  if (plan.kind === 'ready') return `${plan.dayName} is the planned session, and it is not logged yet.`;
  return '';
}

function recentLine(context) {
  if (!context.recent?.length) return '';
  const bits = context.recent.map((day) => `${day.protein} g protein${day.workout ? ' and a workout' : ''}`);
  return `The last few days logged ${bits.join('; ')}.`;
}

function hitReply(context) {
  const movement = context.plan?.kind === 'ready' ? ` ${context.plan.dayName} is logged.` : '';
  const rest = context.plan?.kind === 'rest' ? ` ${context.plan.dayName} is the rest day in the plan.` : '';
  return `You hit today's goals. Protein is at ${context.today.protein} of ${context.goals.protein} g, and calories are on the day's target.${movement}${rest} That's a solid day for longevity, movement, and function.`;
}

function openReply(context) {
  const gaps = context.gaps.map((gap) => gap.text).join(', ');
  const plan = planLine(context);
  const recent = recentLine(context);
  return [progressLine(context), gaps ? `Still open: ${gaps}.` : '', plan, recent].filter(Boolean).join(' ');
}

/** Deterministic coach line. The preview uses this when no model key is set. */
export function coachReply(text, context) {
  if (!context?.goals) {
    return "Tell me what you ate or how you trained, or ask how today is going. I'll use the goals saved in PepStep.";
  }
  const raw = String(text || '').toLowerCase();
  if (/\b(my goals|remind me|what are my goals|targets)\b/.test(raw)) {
    return `${goalLine(context)} ${progressLine(context)}`;
  }
  if (context.status === 'hit' && /\b(how am i|doing today|missing|check-?in|on track)\b/.test(raw)) {
    return hitReply(context);
  }
  if (/\b(missing|short|gap|behind|left to)\b/.test(raw)) {
    if (!context.gaps.length) return hitReply(context);
    return `Here's what's still open. ${context.gaps.map((gap) => gap.text).join('. ')}. ${goalLine(context)}`;
  }
  if (context.status === 'hit') return hitReply(context);
  return `${openReply(context)} ${goalLine(context)}`;
}

export function checkInCopy(context) {
  const evening = Number(context?.hour) >= 17;
  if (context?.status === 'hit') {
    return {
      label: evening ? 'Evening check-in' : 'Today',
      title: 'Goals hit',
      status: 'hit',
      text: coachReply('how am I doing today?', context),
    };
  }
  return {
    label: evening ? 'Evening check-in' : 'Today',
    title: evening ? 'Missed' : 'Still open',
    status: evening ? 'missed' : 'open',
    text: context?.gaps?.length
      ? `Still open: ${context.gaps.map((gap) => gap.text).join(', ')}.`
      : coachReply('how am I doing today?', context),
  };
}
