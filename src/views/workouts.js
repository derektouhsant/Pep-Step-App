import { BODY_PARTS, bodyPartName, isCardio } from '../data/exercises.js';
import { cleanName } from '../customItems.js';
import { renderExerciseAddSlot, renderExerciseRows, renderMineTag } from './customForm.js';
import { formatBout, formatClock, isTreadmillBlock, isTreadmillSet } from '../data/treadmill.js';
import { healthBrand } from '../health/copy.js';
import { formatMiles, visibleHealthWorkouts } from '../health/model.js';
import { activeProgramPlan, isProgramPlan, programDoc, resolveToday } from '../program.js';
import { esc, formatDuration, formatPrettyDate, formatTime, todayISO } from '../utils.js';
import { workoutDay, workoutsOnDay } from '../workoutDay.js';
import { icons } from '../icons.js';
import { renderDateNav } from './dateNav.js';
import { renderTreadmillBlock } from './treadmill.js';
import { renderPhasePills, renderTodayProgramCard } from './programCard.js';
import { renderScreenBack, workoutBackLabel } from './workoutBack.js';

export function coverageSet(exercises) {
  const list = Array.isArray(exercises) ? exercises : [];
  return new Set(list.map((e) => e.bodyPart));
}

export function missingParts(exercises) {
  const have = coverageSet(exercises);
  return BODY_PARTS.filter((p) => !have.has(p.id));
}

function coverageGrid(exercises) {
  const have = coverageSet(exercises);
  return `
    <div class="coverage">
      ${BODY_PARTS.map(
        (p) => `<div class="cov ${have.has(p.id) ? 'ok' : ''}">${have.has(p.id) ? '✓ ' : ''}${esc(p.name)}</div>`
      ).join('')}
    </div>
  `;
}

export function renderWorkouts(state, ui, catalog, extras = {}) {
  if (ui.workoutView === 'browse') return renderBrowse(ui, catalog, extras);
  if (ui.workoutView === 'logger') return renderLogger(state, catalog, ui);
  if (ui.workoutView === 'plans') return renderPlans(state, ui);
  if (ui.workoutView === 'program') return renderProgram(state, ui);
  if (ui.workoutView === 'builder') return renderBuilder(ui);
  if (ui.workoutView === 'videos') return renderVideos(ui, catalog);
  return renderHome(state, ui, catalog, extras.health);
}

function backBtn(ui) {
  return renderScreenBack(workoutBackLabel(ui));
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

function setHasLog(set) {
  if (!set || typeof set !== 'object') return false;
  if (set.done) return true;
  if (isTreadmillSet(set)) return true;
  if (set.durationSec != null && set.durationSec !== '') return true;
  if (set.distanceMeters != null && set.distanceMeters !== '') return true;
  if (set.distance != null && set.distance !== '') return true;
  if (set.weight != null && set.weight !== '') return true;
  if (set.reps != null && set.reps !== '') return true;
  return false;
}

function formatSetDetail(ex, set, catalog) {
  const log = resolveLog(ex, catalog);
  if (log === 'treadmill' || isTreadmillSet(set)) return formatBout(set);
  const bits = [];
  const cardio = log === 'duration';
  if (cardio) {
    if (set.reps != null && set.reps !== '') bits.push(`${set.reps} min`);
    else if (set.durationSec != null && set.durationSec !== '') bits.push(formatClock(set.durationSec));
    const miles = formatMiles(set.distanceMeters ?? set.distance);
    if (miles) bits.push(miles);
    if (set.weight != null && set.weight !== '') bits.push(`${set.weight} cal`);
  } else {
    const weight = set.weight != null && set.weight !== '' ? `${set.weight} lb` : '';
    const reps = set.reps != null && set.reps !== '' ? `${set.reps} reps` : '';
    if (weight && reps) bits.push(`${weight} × ${reps}`);
    else if (weight) bits.push(weight);
    else if (reps) bits.push(reps);
    if (set.durationSec != null && set.durationSec !== '') bits.push(formatClock(set.durationSec));
    const miles = formatMiles(set.distanceMeters ?? set.distance);
    if (miles) bits.push(miles);
  }
  if (!bits.length && set.done) return 'Done';
  return bits.join(' · ');
}

function isCustomLoggedExercise(ex, customIds) {
  return Boolean(ex?.custom) || Boolean(ex?.exerciseId && customIds.has(ex.exerciseId));
}

function renderLoggedExercises(workout, catalog, customIds) {
  const exercises = workout?.exercises || [];
  if (!exercises.length) {
    return `<p class="muted" style="margin:8px 0 0">No exercises logged yet.</p>`;
  }
  return exercises
    .map((ex) => {
      const sets = (ex.sets || [])
        .map((set, index) => ({ set, index }))
        .filter(({ set }) => setHasLog(set));
      const rows = sets.length
        ? sets
            .map(({ set, index }) => {
              const detail = formatSetDetail(ex, set, catalog);
              return `
                <div class="logged-set">
                  <span>Set ${index + 1}</span>
                  <span>${esc(detail || '—')}</span>
                </div>`;
            })
            .join('')
        : `<p class="muted" style="margin:4px 0 0">No sets logged yet.</p>`;
      return `
        <div class="logged-exercise">
          <div class="tiny">${esc(bodyPartName(ex.bodyPart))}</div>
          <div class="food-name">${esc(ex.name || 'Exercise')}${isCustomLoggedExercise(ex, customIds) ? renderMineTag() : ''}</div>
          ${ex.target ? `<div class="food-meta">Target ${esc(ex.target)}</div>` : ''}
          ${rows}
        </div>`;
    })
    .join('');
}

function sessionWhen(workout, live) {
  const started = workout.startedAt ? formatTime(workout.startedAt) : '';
  const finished = workout.finishedAt ? formatTime(workout.finishedAt) : '';
  const duration =
    workout.finishedAt && workout.startedAt ? formatDuration(workout.finishedAt - workout.startedAt) : '';
  if (live) return started ? `Started ${started}` : 'In progress';
  const bits = [finished || started, duration].filter(Boolean);
  return bits.join(' · ');
}

function renderManualEntry(entry, catalog, customIds) {
  const workout = entry.workout;
  const count = (workout.exercises || []).length;
  return `
    <section class="card logged-workout">
      <div class="row">
        <div>
          <div class="tiny">${entry.live ? 'In progress' : 'Workout'}</div>
          <div class="meal-title">${esc(workout.name || 'Workout')}</div>
        </div>
        ${entry.live ? '<span class="badge">Live</span>' : ''}
      </div>
      ${workout.programWeek ? `<p class="muted" style="margin:6px 0 0">Week ${esc(workout.programWeek)} of 16</p>` : ''}
      <p class="muted" style="margin:6px 0 0">${esc(sessionWhen(workout, entry.live))}${
        count ? ` · ${count} ${count === 1 ? 'exercise' : 'exercises'}` : ''
      }</p>
      ${renderLoggedExercises(workout, catalog, customIds)}
      ${
        entry.live
          ? `<button class="primary-btn" style="margin-top:12px" data-act="open-logger">Resume workout</button>
             <button class="text-btn" style="width:100%;margin-top:8px" data-act="finish-workout">Finish</button>`
          : ''
      }
    </section>`;
}

function renderHealthEntry(entry, brand) {
  const workout = entry.workout;
  return `
    <section class="card logged-workout">
      <div class="row">
        <div class="meal-title">${esc(workout.name || 'Workout')}</div>
        <span class="health-badge">${esc(brand)}</span>
      </div>
      <p class="muted" style="margin:6px 0 0">${esc(formatTime(workout.finishedAt))} · ${esc(healthDetail(workout))}</p>
    </section>`;
}

function renderEmptyDay(iso) {
  const today = iso === todayISO();
  return `
    <section class="card day-empty">
      <div class="meal-title">${today ? 'Nothing logged today' : 'Nothing logged this day'}</div>
      <p class="muted">When you log a workout, each exercise and set shows up here.</p>
      <button class="primary-btn" data-act="start-workout" data-day="${esc(iso)}">Log a workout</button>
    </section>`;
}

function renderActiveElsewhere(active) {
  const day = workoutDay(active);
  return `
    <section class="card">
      <div class="row">
        <div>
          <div class="tiny">In progress</div>
          <div class="meal-title">${esc(active.name || 'Workout')}</div>
        </div>
        <button class="text-btn" data-act="open-logger">Resume workout</button>
      </div>
      <p class="muted" style="margin:6px 0 0">Started ${day ? esc(formatPrettyDate(day)) : 'another day'}. Finish it before logging another.</p>
    </section>`;
}

function renderReadyHero(iso) {
  return `
    <section class="card hero-card">
      <div class="tiny">Workouts</div>
      <h2 style="margin:6px 0 4px;font-size:20px">Ready when you are</h2>
      <p class="muted">One tap builds four months of movement at home. Bodyweight practice and treadmill time, three days on and one day of rest.</p>
      <button class="cta-btn" data-act="build-program">Build my 4-month plan</button>
      <button class="steel-btn" style="margin-top:8px;width:100%;background:transparent;border:1px solid rgba(255,255,255,.35)" data-act="start-workout" data-day="${esc(iso)}">Start an empty workout</button>
    </section>`;
}

function renderHome(state, ui, catalog, health) {
  const iso = ui?.date || todayISO();
  const brand = healthBrand(health);
  const imported = health?.supported && health.enabled ? visibleHealthWorkouts(health.workouts, state) : [];
  const entries = workoutsOnDay(state, iso, imported);
  const active = state.activeWorkout;
  const activeDay = active ? workoutDay(active) : '';
  const today = todayISO();
  const program = !active && iso === today ? activeProgramPlan(state) : null;
  const customIds = new Set((state.customExercises || []).map((item) => item.id));
  const readyHero = !active && !program && iso === today && !entries.length;
  const cards = entries
    .map((entry) =>
      entry.kind === 'health' ? renderHealthEntry(entry, brand) : renderManualEntry(entry, catalog, customIds)
    )
    .join('');
  const canLogAnother = !active || activeDay !== iso;
  const another =
    entries.length && canLogAnother
      ? `<button class="add-food" data-act="start-workout" data-day="${esc(iso)}">+ Log a workout</button>`
      : '';

  return `
    <div data-date-swipe>
    <div class="stack">
    ${renderDateNav(iso)}
    ${active && activeDay !== iso ? renderActiveElsewhere(active) : ''}
    ${program ? renderTodayProgramCard(program, today) : ''}
    ${readyHero ? renderReadyHero(iso) : ''}
    ${cards}
    ${!entries.length && !readyHero ? renderEmptyDay(iso) : ''}
    ${another}
    <div class="grid-2">
      <button class="tile" data-act="open-browse">
        <h3>Browse exercises</h3>
        <p>Chest, back, legs, and more</p>
      </button>
      <button class="tile" data-act="open-plans">
        <h3>Plans</h3>
        <p>16-week plan, DIY, or AI</p>
      </button>
      <button class="tile" data-act="open-videos">
        <h3>Video library</h3>
        <p>Form videos coming soon</p>
      </button>
      <button class="tile" data-act="open-builder">
        <h3>Plan builder</h3>
        <p>Every body part, then save</p>
      </button>
    </div>
    </div>
    </div>
  `;
}

function exerciseMatches(exercise, q) {
  if (!q) return true;
  return (
    exercise.name.toLowerCase().includes(q) || String(exercise.equipment || '').toLowerCase().includes(q)
  );
}

function renderBrowse(ui, catalog, extras = {}) {
  const part = ui.browsePart || 'chest';
  const q = (ui.search || '').trim().toLowerCase();
  const list = catalog.filter((e) => e.bodyPart === part && exerciseMatches(e, q));
  const elsewhere = q
    ? catalog.filter((e) => e.custom && e.bodyPart !== part && exerciseMatches(e, q))
    : [];
  const offer = renderExerciseAddSlot({ query: ui.search, pool: catalog });
  const typed = cleanName(ui.search);

  return `
    ${backBtn(ui)}
    <h2 style="margin:0 0 10px;color:var(--navy)">Exercises</h2>
    <input class="search" data-act="search" data-keep="search" placeholder="Search this body part" value="${esc(ui.search || '')}" />
    ${extras.libraryNote ? `<p class="muted" data-custom-library-note>${esc(extras.libraryNote)}</p>` : ''}
    ${offer}
    <div class="part-grid" style="margin-bottom:12px">
      ${BODY_PARTS.map(
        (p) => `<button class="part-chip ${p.id === part ? 'active' : ''}" data-act="set-part" data-part="${p.id}">${esc(p.name)}</button>`
      ).join('')}
    </div>
    <section class="card">
      ${
        list.length
          ? renderExerciseRows(list)
          : `<p class="muted">${typed ? 'No exercises match.' : 'Pick a move, or add your own.'}</p>`
      }
      ${
        elsewhere.length
          ? `<p class="tiny" style="margin:12px 0 0">Also in your items</p>${renderExerciseRows(elsewhere)}`
          : ''
      }
    </section>
  `;
}

function resolveLog(ex, catalog) {
  if (ex.log === 'treadmill' || ex.log === 'duration' || ex.log === 'strength') return ex.log;
  if (isTreadmillBlock(ex)) return 'treadmill';
  const cat = catalog.find((c) => c.id === ex.exerciseId);
  if (cat?.log) return cat.log;
  if (isCardio(cat || ex)) return 'duration';
  return 'strength';
}

function renderLogger(state, catalog, ui) {
  const w = state.activeWorkout;
  if (!w) {
    return `${backBtn(ui)}<section class="card"><p>No active workout.</p><button class="primary-btn" data-act="start-workout">Start workout</button></section>`;
  }

  const blocks = (w.exercises || [])
    .map((ex, ei) => {
      const prev = state.lastSets[ex.exerciseId];
      const log = resolveLog(ex, catalog);
      if (log === 'treadmill') return renderTreadmillBlock(ex, ei, prev);
      const cardio = log === 'duration';
      const prevLine = prev
        ? `<div class="prev-line">Previous: ${cardio ? `${esc(prev.reps)} min` : `${esc(prev.weight)} lb × ${esc(prev.reps)}`}</div>`
        : `<div class="prev-line">No previous performance yet</div>`;
      const sets = (ex.sets || [])
        .map(
          (set, si) => `
        <tr>
          <td>${si + 1}</td>
          ${
            cardio
              ? `<td colspan="1"><input inputmode="decimal" data-act="set-field" data-ei="${ei}" data-si="${si}" data-field="reps" value="${esc(set.reps ?? '')}" placeholder="min"></td>
                 <td><input inputmode="decimal" data-act="set-field" data-ei="${ei}" data-si="${si}" data-field="weight" value="${esc(set.weight ?? '')}" placeholder="cals"></td>`
              : `<td><input inputmode="decimal" data-act="set-field" data-ei="${ei}" data-si="${si}" data-field="weight" value="${esc(set.weight ?? '')}" placeholder="lb"></td>
                 <td><input inputmode="decimal" data-act="set-field" data-ei="${ei}" data-si="${si}" data-field="reps" value="${esc(set.reps ?? '')}" placeholder="reps"></td>`
          }
          <td>
            <button class="check ${set.done ? 'on' : ''}" data-act="toggle-set" data-ei="${ei}" data-si="${si}">${set.done ? '✓' : ''}</button>
          </td>
        </tr>`
        )
        .join('');

      return `
        <section class="card">
          <div class="row">
            <div>
              <div class="tiny">${esc(bodyPartName(ex.bodyPart))}</div>
              <div class="meal-title">${esc(ex.name)}</div>
            </div>
            <button class="danger" data-act="remove-exercise" data-ei="${ei}">Remove</button>
          </div>
          ${ex.target ? `<div class="prev-line">Target: ${esc(ex.target)}</div>` : ''}
          ${prevLine}
          <table class="set-table">
            <thead>
              <tr>
                <th>Set</th>
                <th>${cardio ? 'Min' : 'Lbs'}</th>
                <th>${cardio ? 'Cals' : 'Reps'}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>${sets}</tbody>
          </table>
          <button class="text-btn" data-act="add-set" data-ei="${ei}">+ Add set</button>
        </section>
      `;
    })
    .join('');

  return `
    ${backBtn(ui)}
    <div class="row" style="margin-bottom:${w.programWeek ? '4px' : '10px'}">
      <h2 style="margin:0;color:var(--navy)">${esc(w.name || 'Workout')}</h2>
      <button class="steel-btn" data-act="finish-workout">Finish</button>
    </div>
    ${w.programWeek ? `<p class="muted" style="margin:0 0 10px">Week ${w.programWeek} of 16</p>` : ''}
    ${blocks || `<section class="card"><p class="muted">Add an exercise to start logging sets.</p></section>`}
    <button class="primary-btn" data-act="open-browse">Add exercise</button>
  `;
}

function renderProgramCard(plan, todaySlot) {
  const doc = programDoc(plan);
  const where =
    todaySlot?.kind === 'complete'
      ? '16 weeks complete'
      : todaySlot
        ? `Week ${todaySlot.week} of ${todaySlot.totalWeeks}${todaySlot.dayName ? ` · ${todaySlot.dayName}` : ''}`
        : '16 weeks';
  return `
    <section class="card">
      <div class="row">
        <div>
          <div class="meal-title">${esc(plan.name)}</div>
          <div class="muted">${esc(where)} · ${esc(doc?.split || (doc?.daysPerWeek ? `${doc.daysPerWeek} days a week` : '16 weeks'))}</div>
        </div>
        <span class="badge">16 weeks</span>
      </div>
      <div class="grid-2">
        <button class="steel-btn" data-act="open-program">View</button>
        <button class="danger" data-act="end-program">End</button>
      </div>
    </section>
  `;
}

function renderPlans(state, ui) {
  const program = activeProgramPlan(state);
  const plans = (state.plans || []).filter((plan) => !isProgramPlan(plan));
  const todaySlot = program ? resolveToday(program, todayISO()) : null;
  return `
    ${backBtn(ui)}
    <div class="row">
      <h2 style="margin:0;color:var(--navy)">Plans</h2>
      <button class="text-btn" data-act="open-builder">New</button>
    </div>
    ${
      program
        ? renderProgramCard(program, todaySlot)
        : `<section class="card">
            <div class="meal-title">4-month plan</div>
            <p class="muted">One tap builds 16 weeks of movement from the exercise library.</p>
            <button class="cta-btn" data-act="build-program">Build my 4-month plan</button>
          </section>`
    }
    <p class="muted">DIY plans must include every body part. AI plans fill all parts for you.</p>
    ${
      plans.length
        ? plans
            .map(
              (p) => `
      <section class="card">
        <div class="row">
          <div>
            <div class="meal-title">${esc(p.name)}</div>
            <div class="muted">${esc(p.source === 'ai' ? 'AI coverage' : 'DIY')} · ${(Array.isArray(p.exercises) ? p.exercises : []).length} exercises</div>
          </div>
          <span class="badge">${esc(p.source || 'diy')}</span>
        </div>
        ${coverageGrid(p.exercises)}
        <div class="grid-2">
          <button class="steel-btn" data-act="start-plan" data-id="${esc(p.id)}">Start</button>
          <button class="danger" data-act="delete-plan" data-id="${esc(p.id)}">Delete</button>
        </div>
      </section>`
            )
            .join('')
        : program
          ? ''
          : `<section class="card"><p class="muted">No DIY or AI plans yet.</p><button class="primary-btn" data-act="open-builder">Build a custom plan</button></section>`
    }
  `;
}

function renderProgram(state, ui) {
  const plan = activeProgramPlan(state);
  if (!plan) {
    return `
      ${backBtn(ui)}
      <section class="card">
        <h2 style="margin:0 0 8px;color:var(--navy)">No active plan</h2>
        <p class="muted">Build a 16-week movement plan in one tap.</p>
        <button class="cta-btn" data-act="build-program">Build my 4-month plan</button>
      </section>
    `;
  }
  const doc = programDoc(plan);
  const todaySlot = resolveToday(plan, todayISO());
  const currentIndex = todaySlot && todaySlot.kind !== 'complete' ? todaySlot.index : -1;
  const canStart = todaySlot?.kind === 'ready';
  return `
    ${backBtn(ui)}
    <h2 style="margin:0 0 6px;color:var(--navy)">${esc(plan.name)}</h2>
    <p class="muted" style="margin-top:0">${doc.level ? `${esc(doc.level)} · ` : ''}${doc.daysPerWeek ? `${doc.daysPerWeek} days a week · ` : ''}${esc(doc.split || 'movement')} · 16 weeks</p>
    ${renderPhasePills(doc)}
    ${
      canStart
        ? `<button class="cta-btn" style="margin-bottom:14px" data-act="start-program">Start ${esc(todaySlot.dayName || "today's workout")}</button>`
        : ''
    }
    ${doc.weeks
      .map((week, weekIndex) => {
        const open = todaySlot?.week === week.week;
        return `
          <details class="card week-block" ${open ? 'open' : ''}>
            <summary>Week ${week.week} · ${esc(week.phase)}</summary>
            ${week.days
              .map((day, dayIndex) => {
                const absolute = weekIndex * (week.days.length || 7) + dayIndex;
                const current = absolute === currentIndex;
                return `
                  <div class="program-day ${current ? 'is-current' : ''}">
                    <div class="row">
                      <div class="meal-title">${esc(day.name)}${current ? ' · today' : ''}</div>
                    </div>
                    ${
                      day.rest
                        ? `<p class="muted" style="margin:4px 0 0">Rest</p>`
                        : (day.exercises || [])
                            .map(
                              (ex, exerciseIndex) => `
                      <div class="list-row">
                        <div>
                          <div class="food-name">${esc(ex.name)}</div>
                          <div class="food-meta">${esc(ex.target || bodyPartName(ex.bodyPart))}</div>
                        </div>
                        <button class="text-btn" data-act="swap-exercise" data-week="${weekIndex}" data-day="${dayIndex}" data-i="${exerciseIndex}">Swap</button>
                      </div>`
                            )
                            .join('')
                    }
                  </div>
                `;
              })
              .join('')}
          </details>
        `;
      })
      .join('')}
    <div class="program-actions">
      <button class="steel-btn" data-act="regenerate-program">Regenerate plan</button>
      <button class="danger-btn" data-act="end-program">End plan</button>
    </div>
  `;
}

function renderBuilder(ui) {
  const b = ui.builder || { name: '', exercises: [], source: 'diy' };
  const missing = missingParts(b.exercises);
  const canSaveDiy = missing.length === 0 && (b.exercises || []).length > 0;
  const canSaveAi = b.source === 'ai' && missing.length === 0;
  const canSave = b.source === 'ai' ? canSaveAi : canSaveDiy;

  return `
    ${backBtn(ui)}
    <h2 style="margin:0 0 8px;color:var(--navy)">Plan builder</h2>
    <section class="card">
      <div class="field">
        <label for="plan-name">Plan name</label>
        <input id="plan-name" data-act="plan-name" data-keep="plan-name" value="${esc(b.name)}" placeholder="e.g. Full coverage A" />
      </div>
      <div class="grid-2">
        <button class="part-chip ${b.source === 'diy' ? 'active' : ''}" data-act="builder-source" data-source="diy">DIY</button>
        <button class="part-chip ${b.source === 'ai' ? 'active' : ''}" data-act="builder-source" data-source="ai">AI coverage</button>
      </div>
      ${
        b.source === 'diy'
          ? `<p class="warn" style="margin-top:12px">DIY save requires at least one exercise from <strong>every</strong> body part.</p>`
          : `<p class="warn" style="margin-top:12px">AI builds a plan that covers all body parts. You can regenerate or add more.</p>
             <button class="steel-btn" style="margin-top:10px;width:100%" data-act="ai-generate">Generate AI plan</button>`
      }
      ${coverageGrid(b.exercises)}
      ${(b.exercises || [])
        .map(
          (e, i) => `
        <div class="list-row">
          <div>
            <div class="food-name">${esc(e.name)}</div>
            <div class="food-meta">${esc(bodyPartName(e.bodyPart))}</div>
          </div>
          <button class="danger" data-act="builder-remove" data-i="${i}">Remove</button>
        </div>`
        )
        .join('')}
      <button class="add-food" data-act="builder-browse">+ Add exercise</button>
      ${
        !canSave && b.source === 'diy'
          ? `<p class="muted">Still need: ${missing.map((p) => p.name).join(', ') || '—'}</p>`
          : ''
      }
      <button class="primary-btn" data-act="save-plan" ${canSave ? '' : 'disabled'}>Save plan</button>
    </section>
  `;
}

function renderVideos(ui, catalog) {
  const part = ui.browsePart || 'chest';
  const q = (ui.search || '').trim().toLowerCase();
  const list = catalog.filter((e) => e.bodyPart === part && (!q || e.name.toLowerCase().includes(q)));
  const typed = cleanName(ui.search);
  const offer = renderExerciseAddSlot({ query: ui.search, pool: catalog });

  return `
    ${backBtn(ui)}
    <h2 style="margin:0 0 8px;color:var(--navy)">Video library</h2>
    <p class="muted">Placeholders for now — form videos will land here later.</p>
    <input class="search" data-act="search" data-keep="search" placeholder="Search videos" value="${esc(ui.search || '')}" />
    ${offer}
    <div class="part-grid" style="margin-bottom:12px">
      ${BODY_PARTS.map(
        (p) => `<button class="part-chip ${p.id === part ? 'active' : ''}" data-act="set-part" data-part="${p.id}">${esc(p.name)}</button>`
      ).join('')}
    </div>
    ${
      list.length
        ? ''
        : `<p class="muted">${typed ? 'No exercises match.' : 'Pick a move, or add your own.'}</p>`
    }
    ${list
      .map(
        (e) => `
      <button class="card video-thumb" data-act="play-video" data-id="${esc(e.id)}" style="display:block;text-align:left;padding:0;overflow:hidden">
        <div class="video-thumb" style="margin:0;border-radius:16px 16px 0 0">
          <div class="play">${icons.play}</div>
        </div>
        <div style="padding:12px 14px 14px">
          <div class="food-name">${esc(e.name)}${e.custom ? renderMineTag() : ''}</div>
          <div class="food-meta">${esc(bodyPartName(e.bodyPart))} · Video coming soon</div>
        </div>
      </button>`
      )
      .join('')}
  `;
}
