import { emptyDay, getDay } from '../storage.js';
import {
  addDays,
  esc,
  formatDuration,
  formatFullDate,
  formatWhen,
  isoFromTs,
  todayISO,
  weekdayLetter,
} from '../utils.js';
import { workoutDay } from '../workoutDay.js';
import { workoutTreadmillLines } from '../data/treadmill.js';
import { isHealthConnect } from '../health/copy.js';
import { formatMiles, visibleHealthWorkouts } from '../health/model.js';
import { dayTotals, MEALS, renderEnergyBlock } from './diary.js';
import { activeProgramPlan } from '../program.js';
import { buildCoachContext, checkInCopy } from '../ai/coach.js';
import { renderTodayProgramCard } from './programCard.js';

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function viewDay(state, iso) {
  const d = getDay(state, iso) || emptyDay();
  const base = emptyDay();
  return {
    water: typeof d.water === 'number' ? d.water : 0,
    meals: { ...base.meals, ...(d.meals || {}) },
  };
}

function mealCalories(items) {
  return (items || []).reduce((n, item) => n + item.calories * (Number(item.servings) || 0), 0);
}

export function dayHasMeals(day) {
  return MEALS.some((meal) => (day?.meals?.[meal.id] || []).length > 0);
}

export function isActiveDay(state, iso, extraDays) {
  return dayHasMeals(viewDay(state, iso)) || workoutDaySet(state).has(iso) || Boolean(extraDays?.has(iso));
}

export function firstEmptyMeal(day) {
  return MEALS.find((meal) => !(day?.meals?.[meal.id] || []).length)?.id || 'breakfast';
}

export function workoutDaySet(state) {
  const set = new Set();
  for (const w of state.workoutHistory || []) {
    const day = workoutDay(w);
    if (day) set.add(day);
  }
  const activeDay = workoutDay(state.activeWorkout);
  if (activeDay) set.add(activeDay);
  return set;
}

export function lastSevenDays(today) {
  return Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
}

export function movementStreak(state, today, extraDays) {
  let cursor = today;
  if (!isActiveDay(state, today, extraDays)) {
    cursor = addDays(today, -1);
    if (!isActiveDay(state, cursor, extraDays)) return 0;
  }
  let n = 0;
  while (isActiveDay(state, cursor, extraDays) && n < 365) {
    n += 1;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export function todayWorkoutStatus(state, today) {
  const active = state.activeWorkout;
  if (active) {
    return { kind: 'progress', label: 'In progress', workout: active };
  }
  const finishedToday = (state.workoutHistory || []).find((w) => workoutDay(w) === today);
  if (finishedToday) {
    return { kind: 'done', label: 'Finished', workout: finishedToday };
  }
  return { kind: 'none', label: 'None yet', workout: null };
}

function lastWorkout(state) {
  if (state.activeWorkout) return state.activeWorkout;
  return (state.workoutHistory || [])[0] || null;
}

function mealSnapshot(day) {
  const logged = MEALS.filter((meal) => (day.meals[meal.id] || []).length > 0);
  if (!logged.length) {
    return `
      <p class="empty-meal">Nothing logged yet</p>
      <button class="add-food" data-act="home-log-food">Log food in Diary</button>
    `;
  }
  return `
    <div class="home-meals">
      ${MEALS.map((meal) => {
        const items = day.meals[meal.id] || [];
        const count = items.length;
        const cals = Math.round(mealCalories(items));
        return `
          <button class="home-meal" data-act="home-open-meal" data-meal="${esc(meal.id)}">
            <span>
              <span class="food-name">${esc(meal.name)}</span>
              <span class="food-meta">${count ? `${count} ${count === 1 ? 'item' : 'items'}` : 'Not logged'}</span>
            </span>
            <span class="food-cals">${count ? `${cals}` : '—'}</span>
          </button>`;
      }).join('')}
    </div>
  `;
}

function workoutCard(state, today) {
  const status = todayWorkoutStatus(state, today);
  const last = lastWorkout(state);
  const cardioLine = last ? workoutTreadmillLines(last).join(' · ') : '';
  const lastLine = last
    ? status.kind === 'progress'
      ? `Started ${esc(formatWhen(last.startedAt))} · ${(last.exercises || []).length} exercises${
          cardioLine ? ` · ${esc(cardioLine)}` : ''
        }`
      : `${esc(last.name || 'Workout')} · ${esc(formatWhen(last.finishedAt || last.startedAt))}${
          last.finishedAt && last.startedAt ? ` · ${esc(formatDuration(last.finishedAt - last.startedAt))}` : ''
        }${cardioLine ? ` · ${esc(cardioLine)}` : ''}`
    : 'No sessions yet. Start whenever you are ready.';

  if (status.kind === 'progress') {
    const active = state.activeWorkout;
    const weekLine = active?.programWeek ? `Week ${active.programWeek} of 16 · ` : '';
    return `
      <section class="card hero-card">
        <div class="row">
          <div class="tiny">Today's workout</div>
          <span class="status-pill live">${esc(status.label)}</span>
        </div>
        <h3 class="home-card-title">${esc(activeName(state))}</h3>
        <p class="muted">${weekLine}${lastLine}</p>
        <div class="grid-2" style="margin-top:12px">
          <button class="steel-btn" data-act="open-logger">Resume</button>
          <button class="steel-btn" data-act="go-workouts" style="background:transparent;border:1px solid rgba(255,255,255,.35)">Open Workouts</button>
        </div>
      </section>
    `;
  }

  const program = activeProgramPlan(state);
  if (program) return renderTodayProgramCard(program, today);

  return `
    <section class="card">
      <div class="row">
        <div class="tiny">Workouts</div>
        <span class="status-pill ${status.kind}">${esc(status.label)}</span>
      </div>
      <h3 class="home-card-title">Build a 16-week plan</h3>
      <p class="muted">One tap builds four months of movement at home. Bodyweight practice and treadmill time, three days on and one day of rest.</p>
      <button class="cta-btn" data-act="build-program">Build my 4-month plan</button>
      <p class="muted" style="margin:12px 0 0">${lastLine}</p>
      <button class="text-btn" style="width:100%;margin-top:8px" data-act="start-workout">Start an empty workout</button>
    </section>
  `;
}

function activeName(state) {
  return state.activeWorkout?.name || 'Workout';
}

function healthDetail(workout) {
  const parts = [];
  const seconds = Number(workout.durationSec) || 0;
  parts.push(seconds > 0 && seconds < 60 ? `${seconds} sec` : formatDuration(seconds * 1000));
  const miles = formatMiles(workout.distanceMeters);
  if (miles) parts.push(miles);
  if (workout.avgHeartRate) parts.push(`${workout.avgHeartRate} bpm avg`);
  if (workout.calories > 0) parts.push(`${workout.calories} cal`);
  return parts.join(' · ');
}

function healthDaySet(workouts) {
  const set = new Set();
  for (const workout of workouts || []) {
    if (workout.finishedAt) set.add(isoFromTs(workout.finishedAt));
  }
  return set;
}

function appleHealthHome(health, todayWorkouts, steps) {
  if (!health?.supported) return '';
  if (isHealthConnect(health)) return healthConnectHome(health, todayWorkouts, steps);
  if (!health.enabled) {
    return `
      <section class="card">
        <div class="row">
          <div class="tiny">Apple Health</div>
        </div>
        <h3 class="home-card-title">Steps and Watch workouts</h3>
        <p class="muted">Connect to show today's steps and walking, running, and treadmill workouts from Apple Health. PepStep only reads them, and they stay on this iPhone.</p>
        <button class="steel-btn" style="width:100%;margin-top:12px" data-act="go-more">Connect in More</button>
      </section>
    `;
  }

  const stepLabel = steps == null ? '—' : Number(steps).toLocaleString();
  const imported = todayWorkouts.length
    ? todayWorkouts
        .map(
          (workout) => `
        <div class="history-item">
          <div class="row">
            <strong>${esc(workout.name || 'Workout')}</strong>
            <span class="health-badge">Apple Health</span>
          </div>
          <div class="muted">${esc(healthDetail(workout))}</div>
        </div>`
        )
        .join('')
    : `<p class="muted" style="margin:8px 0 0">No walking, running, or treadmill workouts from Apple Health today.</p>`;

  return `
    <section class="card">
      <div class="row">
        <div class="tiny">Apple Health</div>
        <span class="health-badge">On this iPhone</span>
      </div>
      <div class="steps-count">${esc(stepLabel)}</div>
      <p class="muted" style="margin:0">Steps today</p>
      ${imported}
    </section>
  `;
}

function healthConnectHome(health, todayWorkouts, steps) {
  if (!health.enabled) {
    return `
      <section class="card">
        <div class="row">
          <div class="tiny">Health Connect</div>
        </div>
        <h3 class="home-card-title">Steps and exercise sessions</h3>
        <p class="muted">Connect to show today's steps and walking, running, and treadmill workouts from Health Connect. PepStep only reads them, and they stay on this phone.</p>
        <button class="steel-btn" style="width:100%;margin-top:12px" data-act="go-more">Connect in More</button>
      </section>
    `;
  }

  const stepLabel = steps == null ? '—' : Number(steps).toLocaleString();
  const imported = todayWorkouts.length
    ? todayWorkouts
        .map(
          (workout) => `
        <div class="history-item">
          <div class="row">
            <strong>${esc(workout.name || 'Workout')}</strong>
            <span class="health-badge">Health Connect</span>
          </div>
          <div class="muted">${esc(healthDetail(workout))}</div>
        </div>`
        )
        .join('')
    : `<p class="muted" style="margin:8px 0 0">No walking, running, or treadmill workouts from Health Connect today.</p>`;

  return `
    <section class="card">
      <div class="row">
        <div class="tiny">Health Connect</div>
        <span class="health-badge">On this phone</span>
      </div>
      <div class="steps-count">${esc(stepLabel)}</div>
      <p class="muted" style="margin:0">Steps today</p>
      ${imported}
    </section>
  `;
}

function weekCard(state, today, extraDays) {
  const days = lastSevenDays(today);
  const activeCount = days.filter((iso) => isActiveDay(state, iso, extraDays)).length;
  const streak = movementStreak(state, today, extraDays);
  const streakLine =
    streak > 0
      ? `${streak} day${streak === 1 ? '' : 's'} in a row`
      : 'Log a meal or a session to start a streak';

  return `
    <section class="card">
      <div class="row">
        <div>
          <div class="tiny">This week</div>
          <div class="meal-title">Movement glance</div>
        </div>
        <div class="cup-count" style="margin:0">${activeCount}/7 days</div>
      </div>
      <p class="muted" style="margin:6px 0 0">${esc(streakLine)}</p>
      <div class="week-row">
        ${days
          .map((iso) => {
            const on = isActiveDay(state, iso, extraDays);
            const isToday = iso === today;
            return `
              <button class="week-day ${on ? 'on' : ''} ${isToday ? 'today' : ''}" data-act="go-diary-date" data-date="${esc(iso)}" aria-label="${esc(formatFullDate(iso))}">
                <span>${esc(weekdayLetter(iso))}</span>
                <span class="week-dot"></span>
              </button>`;
          })
          .join('')}
      </div>
    </section>
  `;
}

function checkInCard(state, today) {
  const copy = checkInCopy(buildCoachContext(state, { today, hour: new Date().getHours() }));
  return `
    <section class="card ai-checkin" data-ai-checkin data-status="${esc(copy.status)}">
      <div class="row">
        <span class="tiny">${esc(copy.label)}</span>
        <span class="ai-checkin-badge ${esc(copy.status)}">${esc(copy.title)}</span>
      </div>
      <p class="ai-checkin-text">${esc(copy.text)}</p>
      <button type="button" class="text-btn" data-act="open-ai-chat">Talk it through</button>
    </section>
  `;
}

export function renderHome(state, extras = {}) {
  const today = todayISO();
  const day = viewDay(state, today);
  const totals = dayTotals(day);
  const cups = Math.max(1, Number(state.goals.waterCups) || 8);
  const water = Number(day.water) || 0;
  const waterPct = cups > 0 ? Math.min(100, (water / cups) * 100) : 0;
  const health = extras.health;
  const imported = health?.supported && health.enabled ? visibleHealthWorkouts(health.workouts, state) : [];
  const todayImported = imported.filter((workout) => workout.finishedAt && isoFromTs(workout.finishedAt) === today);
  const extraDays = healthDaySet(imported);

  return `
    <div class="home-hello">
      <div class="tiny">${esc(greeting())}</div>
      <h2>${esc(formatFullDate(today))}</h2>
      <p class="muted">Longevity is Movement.</p>
    </div>

    <button type="button" class="ai-launch" data-act="open-ai-chat">
      <span class="ai-launch-kicker">Log in one sentence</span>
      <span class="ai-launch-title">Tell PepStep what you ate or how you trained</span>
      <span class="ai-launch-meta">Type or tap the mic</span>
    </button>

    ${checkInCard(state, today)}

    <section class="card">
      <div class="row">
        <span class="tiny">Nutrition</span>
        <button class="text-btn" data-act="go-diary">Open Diary</button>
      </div>
      ${renderEnergyBlock(totals, state.goals)}
      <button class="home-water" data-act="go-diary">
        <span>Water</span>
        <div class="macro-track"><div class="macro-fill light" style="width:${waterPct}%"></div></div>
        <span class="macro-nums">${water}/${cups} cups</span>
      </button>
      ${mealSnapshot(day)}
    </section>

    ${workoutCard(state, today)}
    ${appleHealthHome(health, todayImported, health?.stepsToday)}
    ${weekCard(state, today, extraDays)}
  `;
}
