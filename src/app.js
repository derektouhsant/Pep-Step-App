import { FOODS } from './data/foods.js';
import { foodWithPortion, loggedFoodName, mergeFoodResults } from './data/foodSearch.js';
import { isCloudConfigured, lookupCatalogBarcode, searchCatalog } from './cloud/foodCatalog.js';
import { getSupabase } from './cloud/supabase.js';
import { EXERCISES, BODY_PARTS, exercisesByPart } from './data/exercises.js';
import {
  CUSTOM_EXERCISE_LOCAL_NOTE,
  buildCustomExercise,
  buildCustomFood,
  cleanName,
  exerciseKindFromLog,
  macroIssue,
  parseServingsInput,
  normalizeCustomExerciseList,
  normalizeCustomFoodList,
} from './customItems.js';
import { formatBout, isTreadmillBlock, splitDuration, treadmillBout } from './data/treadmill.js';
import { mountWheels } from './wheels.js';
import { loadState, saveState, getDay, emptyDay, defaultState, clearLocalState } from './storage.js';
import { esc, uid, todayISO, addDays, num } from './utils.js';
import { dateSwipeDelta, explicitWorkoutDay, workoutDay } from './workoutDay.js';
import { icons } from './icons.js';
import { renderDiary, MEALS, dayTotals, calorieProgress } from './views/diary.js';
import { renderHighlightSheet, renderNutrientSheet } from './views/microReport.js';
import { normalizeMicroPrefs, setCustomTarget, toggleHighlighted } from './micros.js';
import { renderHome, firstEmptyMeal } from './views/home.js';
import { renderChatSheet } from './views/chatSheet.js';
import { interpret } from './ai/interpret.js';
import { applyResolvedLog, diaryItemFromFood, summarize, undoResolvedLog } from './ai/resolve.js';
import { listenOnce, speechSupport } from './ai/voice.js';
import { clearLocalAiLog, recordAiEvent } from './ai/aiLog.js';
import { buildCoachContext, checkInCopy } from './ai/coach.js';
import { clearChat, loadChat, saveChat } from './ai/chatStore.js';
import { renderWorkouts, missingParts } from './views/workouts.js';
import {
  activeProgramPlan,
  advanceProgram,
  buildProgramPlan,
  isProgramPlan,
  programDoc,
  resolveToday,
  sessionExercises,
  swapProgramExercise,
} from './program.js';
import { renderMore, renderInstallTip } from './views/more.js';
import { renderPrimer } from './views/lockScreen.js';
import { applyChoice, applyPermissionResult, daySnapshot, enableLockScreenAction, returningUserPrimer } from './lockscreen/model.js';
import { readDayPrefs, writeDayPrefs } from './lockscreen/prefs.js';
import {
  currentOsStatus,
  initDaySurface,
  noteOsStatus,
  queueDaySurface,
  requestNotificationPermission,
  resetDaySurface,
  stopDaySurface,
  syncDaySurface,
} from './lockscreen/runtime.js';
import { renderOnboarding, renderOnboardingWait } from './views/onboarding.js';
import {
  ONBOARDING_FLOW,
  ageError,
  applyBodySize,
  buildOnboarding,
  cloneAnswers,
  heightError,
  isOnboardingSettled,
  onboardingGate,
  readHeightCm,
  readWeightKg,
  switchUnits,
  toggleSkipMove,
  weightError,
  withEstimate,
} from './onboarding.js';
import { buildPersonalizedPlan } from './planBuild.js';
import { renderAlcoholWarning } from './views/alcoholWarning.js';
import { renderExerciseAddSlot, renderExerciseRows, renderExerciseSheet, renderFoodSheet } from './views/customForm.js';
import { isPrivacyPath, privacyHref, renderPrivacy } from './privacy.js';
import { isGhostSheetDismiss } from './sheetTap.js';
import { validateNewPassword } from './cloud/passwordRules.js';
import {
  initCloud,
  getSyncInfo,
  schedulePush,
  sendMagicLink,
  sendPasswordReset,
  signInWithPassword,
  signUpWithPassword,
  updatePassword,
  signOut,
  endLocalSession,
  deleteOwnAccount,
  dismissA2hs,
  isStandaloneApp,
  clearCloudData,
  syncNow,
} from './cloud/sync.js';
import { clearHealthDeviceCache, connectHealth, disconnectHealth, getHealthSnapshot, initHealth } from './health/health.js';
import { App } from '@capacitor/app';
import { applySafeTop, isNativeAndroid, isNativeApp, initNativeShell, lockNativeViewport } from './native/platform.js';
import {
  exerciseFormReturnsToLogger,
  workoutBackStep,
  workoutsTabResets,
} from './views/workoutBack.js';

let state = loadState();
const ui = {
  tab: 'home',
  date: todayISO(),
  workoutView: 'home',
  browsePart: 'chest',
  search: '',
  sheet: null,
  toast: '',
  builder: { name: '', exercises: [], source: 'diy' },
  builderReturn: 'workout',
  browseReturn: 'home',
  authEmail: '',
  authPassword: '',
  authPassword2: '',
  authShowPassword: false,
  authShowPassword2: false,
  authErrors: {},
  authSentKind: '',
  authScreen: '',
  screen: 'app',
  diaryPane: 'diary',
  privacyFromApp: false,
  accountNotice: '',
  onboardStep: 0,
  onboardDraft: null,
  onboardForce: false,
  onboardEdit: '',
  onboardPanel: '',
  onboardPlan: null,
  onboardNotice: '',
  onboardSending: false,
  onboardSent: false,
  primerQueued: false,
};

let onboardLatched = false;

let toastTimer = 0;
let aiListen = null;
let aiListenGen = 0;

function persist() {
  state.meta = { ...(state.meta || {}), savedAt: Date.now() };
  saveState(state);
  schedulePush();
  queueDaySurface();
}

function day() {
  if (!state.diary[ui.date]) {
    state.diary[ui.date] = emptyDay();
  }
  const d = state.diary[ui.date];
  if (!d.meals) d.meals = emptyDay().meals;
  for (const meal of MEALS) {
    if (!Array.isArray(d.meals[meal.id])) d.meals[meal.id] = [];
  }
  if (typeof d.water !== 'number') d.water = 0;
  return d;
}

export function toast(message, duration = 2200) {
  ui.toast = message;
  paintToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    ui.toast = '';
    paintToast();
  }, duration);
}

function paintToast() {
  const el = document.getElementById('toast');
  if (!el) return;
  if (!ui.toast) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = ui.toast;
}

function allFoods() {
  return [...normalizeCustomFoodList(state.customFoods), ...FOODS];
}

let foodSearchTimer = 0;
let foodSearchSeq = 0;
let barcodeTimer = 0;
let barcodeSeq = 0;

function scheduleCatalogSearch() {
  window.clearTimeout(foodSearchTimer);
  const sheet = ui.sheet;
  if (!sheet || sheet.type !== 'food') return;
  const query = sheet.query || '';
  if (query.trim().length < 2 || !isCloudConfigured()) {
    sheet.remote = [];
    sheet.remoteStatus = isCloudConfigured() ? 'idle' : 'offline';
    return;
  }
  sheet.remoteStatus = 'loading';
  const seq = ++foodSearchSeq;
  foodSearchTimer = window.setTimeout(async () => {
    const result = await searchCatalog(query);
    if (seq !== foodSearchSeq) return;
    if (!ui.sheet || ui.sheet.type !== 'food' || ui.sheet.food) return;
    if ((ui.sheet.query || '') !== query) return;
    ui.sheet.remote = result.foods;
    ui.sheet.remoteStatus = result.status;
    render();
  }, 280);
}

function scheduleBarcodeLookup() {
  window.clearTimeout(barcodeTimer);
  const sheet = ui.sheet;
  if (!sheet || sheet.type !== 'food') return;
  const digits = String(sheet.barcode || '').replace(/\D/g, '');
  if (digits.length < 8 || !isCloudConfigured()) {
    sheet.barcodeHit = null;
    sheet.barcodeStatus = '';
    return;
  }
  sheet.barcodeStatus = 'loading';
  const seq = ++barcodeSeq;
  barcodeTimer = window.setTimeout(async () => {
    const hit = await lookupCatalogBarcode(digits);
    if (seq !== barcodeSeq) return;
    if (!ui.sheet || ui.sheet.type !== 'food' || ui.sheet.food) return;
    ui.sheet.barcodeHit = hit;
    ui.sheet.barcodeStatus = hit ? 'ready' : 'miss';
    render();
  }, 300);
}

function allExercises() {
  return [...normalizeCustomExerciseList(state.customExercises), ...EXERCISES];
}

function findExercise(id) {
  return allExercises().find((exercise) => exercise.id === id) || null;
}

function libraryNote() {
  const sync = getSyncInfo();
  if (sync.user && sync.customExercisesRemote === false) return CUSTOM_EXERCISE_LOCAL_NOTE;
  return '';
}

function renderSheet() {
  const s = ui.sheet;
  if (!s) return '';

  if (s.type === 'food') return foodSheet(s);
  if (s.type === 'custom-exercise') return renderExerciseSheet({ sheet: s, note: libraryNote() });
  if (s.type === 'goals') return goalsSheet();
  if (s.type === 'entry') return entrySheet(s);
  if (s.type === 'video') return videoSheet(s);
  if (s.type === 'confirm-finish') return finishSheet();
  if (s.type === 'swap-exercise') return swapSheet(s);
  if (s.type === 'confirm-regenerate') return regenerateSheet();
  if (s.type === 'confirm-end-program') return endProgramSheet();
  if (s.type === 'confirm-reset') return resetSheet();
  if (s.type === 'confirm-delete-account') return deleteAccountSheet();
  if (s.type === 'confirm-delete-account-final') return deleteAccountFinalSheet(s);
  if (s.type === 'ai-chat') return renderChatSheet(s);
  if (s.type === 'notify-primer') return renderPrimer();
  if (s.type === 'nutrient') return renderNutrientSheet(state, day(), s.nutrientId, s.draft || {});
  if (s.type === 'highlights') return renderHighlightSheet(state);
  return '';
}

function foodSheet(s) {
  const merged = mergeFoodResults({
    customFoods: normalizeCustomFoodList(state.customFoods),
    bundled: FOODS,
    remote: s.barcodeHit ? [s.barcodeHit, ...(s.remote || [])] : s.remote || [],
    query: s.query || '',
    remoteStatus: s.remoteStatus || (isCloudConfigured() ? 'idle' : 'offline'),
  });
  s.results = merged.foods;
  return renderFoodSheet({
    mealLabel: labelMeal(s.meal),
    sheet: { ...s, prepared: true, catalog: true, catalogSource: merged.source },
    foods: merged.foods,
  });
}

function goalField(id, label, value) {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" data-keep="${id}" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" value="${esc(value)}" /></div>`;
}

function goalsSheet() {
  const g = state.goals;
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <div class="row">
          <h3 style="margin:0;color:var(--navy)">Daily goals</h3>
          <button type="button" class="text-btn" data-act="close-sheet">Close</button>
        </div>
        ${goalField('g-cal', 'Calories', g.calories)}
        <div class="macro-inputs">
          ${goalField('g-c', 'Carbs (g)', g.carbs)}
          ${goalField('g-p', 'Protein (g)', g.protein)}
          ${goalField('g-f', 'Fat (g)', g.fat)}
          ${goalField('g-w', 'Water (cups)', g.waterCups)}
        </div>
        <button type="button" class="primary-btn" data-act="save-goals">Save goals</button>
      </div>
    </div>
  `;
}

function entrySheet(s) {
  const item = s.item;
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">${esc(item.name)}</h3>
        <p class="muted">${esc(item.serving)}</p>
        ${renderAlcoholWarning(item)}
        <div class="field"><label for="entry-servings">Servings</label><input id="entry-servings" data-act="entry-servings" inputmode="decimal" autocomplete="off" value="${esc(item.servings)}" /></div>
        <button class="primary-btn" data-act="save-entry">Update</button>
        <button class="danger" style="width:100%;margin-top:12px" data-act="delete-entry">Remove from diary</button>
      </div>
    </div>
  `;
}

function videoSheet(s) {
  const ex = findExercise(s.id);
  if (!ex) return '';
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <div class="video-thumb"><div class="play">${icons.play}</div></div>
        <h3 style="margin:0;color:var(--navy)">${esc(ex.name)}</h3>
        <p class="muted">${esc(ex.equipment)} · Video coming soon</p>
        ${
          ex.custom
            ? `<button type="button" class="text-btn" style="width:100%;margin-bottom:8px" data-act="edit-custom-exercise" data-id="${esc(ex.id)}">Edit</button>`
            : ''
        }
        <button class="primary-btn" data-act="close-sheet">Close</button>
      </div>
    </div>
  `;
}

function swapSheet(s) {
  const plan = activeProgramPlan(state);
  const day = programDoc(plan)?.weeks?.[s.week]?.days?.[s.day];
  const current = day?.exercises?.[s.index];
  const part = s.part || current?.bodyPart || 'chest';
  const q = (s.query || '').trim().toLowerCase();
  const pool = allExercises();
  const matches = pool
    .filter((ex) => ex.bodyPart === part)
    .filter((ex) => !q || ex.name.toLowerCase().includes(q) || String(ex.equipment || '').toLowerCase().includes(q))
    .slice(0, 40);
  const note = libraryNote();
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <div class="row">
          <h3 style="margin:0;color:var(--navy)">Swap exercise</h3>
          <button class="text-btn" data-act="close-sheet">Close</button>
        </div>
        <p class="muted">${current ? `Replacing ${esc(current.name)}. The sets and reps stay with this slot.` : 'Pick a movement from the library.'}</p>
        ${note ? `<p class="muted" data-custom-library-note>${esc(note)}</p>` : ''}
        <input class="search" data-act="swap-query" data-keep="swap-query" placeholder="Search exercises" value="${esc(s.query || '')}" />
        ${renderExerciseAddSlot({ query: s.query, pool })}
        <div class="part-grid" style="margin-bottom:12px">
          ${BODY_PARTS.map(
            (item) =>
              `<button class="part-chip ${item.id === part ? 'active' : ''}" data-act="swap-part" data-part="${item.id}">${esc(item.name)}</button>`
          ).join('')}
        </div>
        ${matches.length ? renderExerciseRows(matches, { action: 'pick-swap', actionLabel: 'Swap' }) : `<p class="muted">${q ? 'No exercises match.' : 'Pick a move, or add your own.'}</p>`}
      </div>
    </div>
  `;
}

function regenerateSheet() {
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">Regenerate this plan?</h3>
        <p class="muted">This builds a new 16-week plan from the current template and starts again at week 1. Logged workouts stay in history.</p>
        <button class="primary-btn" data-act="confirm-regenerate">Regenerate</button>
        <button class="text-btn" style="width:100%;margin-top:8px" data-act="close-sheet">Cancel</button>
      </div>
    </div>
  `;
}

function endProgramSheet() {
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">End this plan?</h3>
        <p class="muted">Today’s workout comes off Home. Workouts you already logged stay in history.</p>
        <button class="danger-btn" data-act="confirm-end-program">End plan</button>
        <button class="text-btn" style="width:100%;margin-top:8px" data-act="close-sheet">Cancel</button>
      </div>
    </div>
  `;
}

function finishSheet() {
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">Finish workout?</h3>
        <p class="muted">Checked sets are saved as previous performance. Treadmill keeps incline, speed, and time from the last bout.</p>
        <button class="primary-btn" data-act="confirm-finish">Finish &amp; save</button>
        <button class="text-btn" style="width:100%;margin-top:8px" data-act="close-sheet">Keep going</button>
      </div>
    </div>
  `;
}

function deleteAccountSheet() {
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">Delete account?</h3>
        <p class="muted">This permanently deletes your PepStep account and all synced diary and workout data. It cannot be undone.</p>
        <button type="button" class="primary-btn" data-act="delete-account-continue">Continue</button>
        <button type="button" class="text-btn" style="width:100%;margin-top:8px" data-act="close-sheet">Cancel</button>
      </div>
    </div>
  `;
}

function deleteAccountFinalSheet(s) {
  const busy = Boolean(s.busy);
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">Permanently delete your account?</h3>
        <p class="muted">Your sign-in and every synced diary entry, custom food, workout, plan, and starter answer will be deleted. It cannot be undone.</p>
        ${s.error ? `<p class="warn" data-delete-error>${esc(s.error)}</p>` : ''}
        <button type="button" class="danger-btn" data-act="confirm-delete-account" ${busy ? 'disabled' : ''}>${busy ? 'Deleting account…' : 'Delete account'}</button>
        <button type="button" class="text-btn" style="width:100%;margin-top:8px" data-act="close-sheet" ${busy ? 'disabled' : ''}>Cancel</button>
      </div>
    </div>
  `;
}

function resetSheet() {
  const signedIn = Boolean(getSyncInfo().user);
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <h3 style="margin:0 0 8px;color:var(--navy)">Clear ${signedIn ? 'local and cloud' : 'local'} data?</h3>
        <p class="muted">${
          signedIn
            ? 'This removes diary entries, goals, workouts, plans, and starter answers on this device and in your PepStep account.'
            : 'This removes diary entries, goals, workouts, plans, and starter answers stored on this device.'
        }</p>
        <button class="primary-btn" data-act="confirm-reset">Clear data</button>
        <button class="text-btn" style="width:100%;margin-top:8px" data-act="close-sheet">Cancel</button>
      </div>
    </div>
  `;
}

function labelMeal(id) {
  return MEALS.find((m) => m.id === id)?.name || id;
}

function header() {
  const { left } = calorieProgress(dayTotals(getDay(state, todayISO())), state.goals);
  const extra =
    ui.tab === 'home'
      ? `<button class="header-chip" data-act="go-diary">${left >= 0 ? `${left} left` : `${Math.abs(left)} over`}</button>`
      : ui.tab === 'diary'
        ? `<button class="header-chip" data-act="open-goals">${state.goals.calories} cal</button>`
        : ui.tab === 'workouts' && state.activeWorkout
          ? `<button class="header-chip" data-act="open-logger">Live</button>`
          : '';
  return `
    <header class="app-header">
      <div class="brand">
        <div class="brand-name">PepStep</div>
        <div class="brand-tag">Put a Pep in Your Step</div>
      </div>
      <div class="header-actions">${extra}</div>
    </header>
  `;
}

function tabbar() {
  const tabs = [
    { id: 'home', label: 'Home', icon: icons.home },
    { id: 'diary', label: 'Diary', icon: icons.diary },
    { id: 'workouts', label: 'Workouts', icon: icons.workouts },
    { id: 'more', label: 'More', icon: icons.more },
  ];
  return `
    <nav class="tabbar">
      ${tabs
        .map(
          (t) => `
        <button class="tab ${ui.tab === t.id ? 'active' : ''}" data-act="tab" data-tab="${t.id}" ${ui.tab === t.id ? 'aria-current="page"' : ''}>
          ${t.icon}
          <span>${t.label}</span>
        </button>`
        )
        .join('')}
    </nav>
  `;
}

function viewHtml() {
  const health = getHealthSnapshot();
  if (ui.tab === 'home') return renderHome(state, { health });
  if (ui.tab === 'workouts') return renderWorkouts(state, ui, allExercises(), { health, libraryNote: libraryNote() });
  if (ui.tab === 'more') {
    return renderMore(state, ui, getSyncInfo(), {
      health,
      native: isNativeApp(),
      platform: isNativeAndroid() ? 'android' : isNativeApp() ? 'ios' : 'web',
      privacyHref: privacyHref(isNativeApp()),
      today: todayISO(),
      daySurface: {
        prefs: readDayPrefs(),
        snapshot: daySnapshot(state, todayISO()),
        osStatus: currentOsStatus(),
        now: new Date(),
      },
    });
  }
  return renderDiary(state, ui, day());
}

function installBannerHtml() {
  if (ui.tab === 'more') return '';
  if (ui.tab === 'workouts' && ui.workoutView !== 'home') return '';
  if (getSyncInfo().a2hsDismissed || isStandaloneApp()) return '';
  return renderInstallTip({ compact: true });
}

function hasStoredAuth() {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('sb-') || !key.includes('auth')) continue;
      const raw = localStorage.getItem(key) || '';
      if (raw.includes('access_token') || raw.includes('refresh_token')) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function onboardingMode() {
  if (ui.screen === 'privacy') return 'app';
  const sync = getSyncInfo();
  const mode = onboardingGate(state, {
    signedIn: Boolean(sync.user) || (!sync.authReady && hasStoredAuth()),
    authReady: sync.authReady !== false,
    force: ui.onboardForce,
    latched: onboardLatched,
  });
  if (mode === 'app') onboardLatched = false;
  return mode;
}

function resetOnboardUi() {
  ui.onboardStep = 0;
  ui.onboardDraft = null;
  ui.onboardForce = false;
  ui.onboardEdit = '';
  ui.onboardPlan = null;
  ui.onboardPanel = '';
  ui.onboardNotice = '';
  ui.onboardSending = false;
  ui.onboardSent = false;
  onboardLatched = false;
}

function ensureOnboardDraft() {
  if (!ui.onboardDraft) ui.onboardDraft = cloneAnswers(state.onboarding?.answers);
  return ui.onboardDraft;
}

function closeOnboarding({ home = false } = {}) {
  ui.onboardForce = false;
  ui.onboardEdit = '';
  ui.onboardPlan = null;
  ui.onboardStep = 0;
  ui.onboardPanel = '';
  ui.onboardNotice = '';
  ui.onboardSending = false;
  ui.onboardSent = false;
  onboardLatched = false;
  ui.onboardDraft = null;
  if (home) ui.tab = 'home';
}

function stepIndex(id) {
  return ONBOARDING_FLOW.findIndex((step) => step.id === id);
}

function goToStep(id) {
  ui.onboardPanel = '';
  ui.onboardNotice = '';
  ui.onboardStep = Math.max(0, stepIndex(id));
  if (id === 'preview') ui.onboardPlan = buildPersonalizedPlan(ensureOnboardDraft(), { startDate: todayISO() });
}

function captureOnboardFields() {
  const draft = ensureOnboardDraft();
  const age = val('onboard-age');
  const feet = val('height-ft');
  const inches = val('height-in');
  const cm = val('height-cm');
  const weight = val('onboard-weight');
  if (age) draft.age = Number(age);
  else if (document.querySelector('[data-keep="onboard-age"]')) draft.age = null;
  if (feet !== '') draft.heightFeet = feet;
  if (inches !== '') draft.heightInches = inches;
  if (cm !== '') draft.heightCmText = cm;
  if (weight !== '') draft.weightText = weight;
  return draft;
}

function sizedDraft() {
  return applyBodySize(captureOnboardFields());
}

function rememberEstimate(draft) {
  const next = withEstimate(draft);
  ui.onboardDraft = next;
  return next;
}

// First launch and More → Recalculate both save through rememberEstimate.
// Opening the app does not rewrite a stored maintenance or calorie goal.
// Diary Edit goals can change calories, and nothing records that edit as a
// separate override, so a launch refresh could replace a number they typed.

function installPlan(answers) {
  const plan = buildPersonalizedPlan(answers, { startDate: todayISO() });
  state.plans = [plan, ...(state.plans || []).filter((item) => !isProgramPlan(item))];
  return plan;
}

function finishOnboarding(status, { home = true, tab = '' } = {}) {
  const fromEdit = Boolean(ui.onboardEdit);
  const draft = rememberEstimate(ensureOnboardDraft());
  if (draft.calorieTarget) state.goals = { ...state.goals, calories: draft.calorieTarget };
  if (draft.wantPlan === 'yes' && ui.onboardEdit !== 'calories') installPlan(draft);
  state.onboarding = buildOnboarding(status, draft);
  closeOnboarding({ home });
  if (tab) ui.tab = tab;
  persist();
  if (!fromEdit) ui.primerQueued = true;
}

let launchPrimerSettled = false;

function considerReturningUserPrimer() {
  const decision = returningUserPrimer({
    asked: readDayPrefs().asked,
    osStatus: currentOsStatus(),
    appScreen: ui.screen !== 'privacy' && onboardingMode() === 'app',
    sheetOpen: Boolean(ui.sheet && ui.sheet.type !== 'notify-primer'),
  });
  if (decision === 'wait' || launchPrimerSettled) return;
  launchPrimerSettled = true;
  if (decision === 'queue') {
    ui.primerQueued = true;
    return;
  }
  if (decision === 'grant') {
    noteOsStatus('granted');
    writeDayPrefs(applyPermissionResult(readDayPrefs(), 'granted'));
    void syncDaySurface({ forceStart: true });
  }
}

function consumePrimer() {
  if (!ui.primerQueued) return;
  if (ui.screen === 'privacy') return;
  if (onboardingMode() !== 'app') return;
  if (readDayPrefs().asked) {
    ui.primerQueued = false;
    return;
  }
  if (ui.sheet && ui.sheet.type !== 'notify-primer') return;
  ui.sheet = { type: 'notify-primer' };
  ui.primerQueued = false;
}

function declineDaySurface() {
  writeDayPrefs(applyChoice(readDayPrefs(), 'later'));
  ui.sheet = null;
  ui.primerQueued = false;
  render();
}

async function acceptDaySurface() {
  const os = await requestNotificationPermission();
  noteOsStatus(os);
  writeDayPrefs(applyPermissionResult(readDayPrefs(), os));
  ui.sheet = null;
  ui.primerQueued = false;
  if (readDayPrefs().enabled) await syncDaySurface({ forceStart: true });
  else if (os === 'denied') toast('Notifications stay off. You can turn them on in Settings.');
  render();
}

function latchOnboarding() {
  onboardLatched = true;
}

function currentOnboardStep() {
  const index = Math.min(Math.max(ui.onboardStep || 0, 0), ONBOARDING_FLOW.length - 1);
  return ONBOARDING_FLOW[index];
}

function signupStepIndex() {
  return ONBOARDING_FLOW.findIndex((step) => step.id === 'signup');
}

function advanceOnboarding() {
  const step = currentOnboardStep();
  const draft = rememberEstimate(ensureOnboardDraft());
  ui.onboardNotice = '';
  if (step.id === 'age') {
    const message = ageError(draft.age);
    if (message) {
      ui.onboardNotice = message;
      return;
    }
  }
  if (step.id === 'height') {
    const message = heightError(readHeightCm(draft));
    if (message) {
      ui.onboardNotice = message;
      return;
    }
    ui.onboardDraft = { ...draft, heightCm: readHeightCm(draft) };
  }
  if (step.id === 'weight') {
    const message = weightError(readWeightKg(draft));
    if (message) {
      ui.onboardNotice = message;
      return;
    }
    ui.onboardDraft = { ...draft, weightKg: readWeightKg(draft) };
  }
  if (step.id === 'sex' && !draft.sex) return;
  if (step.id === 'activity' && !draft.activity) return;
  if (step.id === 'exercise' && !draft.exerciseDays) return;
  if (step.id === 'goal' && !draft.goal) return;
  if (step.id === 'goal' && draft.goal === 'maintain') {
    rememberEstimate(ui.onboardDraft);
    goToStep('target');
    return;
  }
  if (step.id === 'pace' && draft.pace == null) return;
  if (step.id === 'target') {
    rememberEstimate(ui.onboardDraft);
    if (ui.onboardEdit === 'calories') {
      finishOnboarding('completed', { home: false, tab: 'more' });
      return;
    }
    goToStep('plan-offer');
    return;
  }
  if (step.id === 'preview') {
    if (ui.onboardEdit === 'plan') {
      finishOnboarding('completed', { home: false, tab: 'more' });
      return;
    }
    goToStep('signup');
    return;
  }
  if (step.id === 'signup') {
    finishOnboarding(draft.calorieTarget ? 'completed' : 'skipped', { home: true });
    return;
  }
  const order = ONBOARDING_FLOW.map((item) => item.id);
  const next = order[order.indexOf(step.id) + 1];
  if (next) goToStep(next);
}

function stepOnboardingBack() {
  latchOnboarding();
  ui.onboardNotice = '';
  ui.onboardSent = false;
  if (ui.onboardPanel === 'forgot') {
    ui.onboardPanel = 'signin';
    ui.onboardSent = false;
    ui.authSentKind = '';
    return true;
  }
  if (ui.onboardPanel === 'signin') {
    ui.onboardPanel = '';
    return true;
  }
  if (ui.onboardStep > 0) {
    const step = currentOnboardStep();
    const draft = ensureOnboardDraft();
    if (step.id === 'target' && draft.goal === 'maintain') {
      goToStep('goal');
      return true;
    }
    if (step.id === 'signup' && draft.wantPlan !== 'yes') {
      goToStep('plan-offer');
      return true;
    }
    if (step.id === 'train-goal') {
      if (ui.onboardEdit === 'plan') return false;
      goToStep('plan-offer');
      return true;
    }
    ui.onboardStep -= 1;
    return true;
  }
  return false;
}

function authEmailValue() {
  return (val('auth-email') || ui.authEmail || '').trim();
}

function saveAuthProgress() {
  if (onboardingMode() !== 'flow' && !ui.onboardForce) return;
  const draft = rememberEstimate(ensureOnboardDraft());
  if (draft.calorieTarget) state.goals = { ...state.goals, calories: draft.calorieTarget };
  if (draft.wantPlan === 'yes' && ui.onboardEdit !== 'calories') installPlan(draft);
  state.onboarding = buildOnboarding(draft.calorieTarget ? 'completed' : 'skipped', draft);
  persist();
}

async function submitOnboardAuth(intent) {
  if (ui.onboardSending) return;
  latchOnboarding();
  const email = authEmailValue();
  ui.authEmail = email;
  ui.authErrors = {};
  ui.onboardNotice = '';
  if (!email.includes('@')) {
    ui.authErrors = { email: 'Enter a valid email.' };
    render();
    return;
  }
  if (intent === 'signup' || intent === 'reset') {
    const message = validateNewPassword(ui.authPassword, ui.authPassword2);
    if (message) {
      ui.authErrors = message.includes('match') ? { confirm: message } : { password: message };
      render();
      return;
    }
  }
  if (intent === 'signin' && !ui.authPassword) {
    ui.authErrors = { password: 'Enter your password.' };
    render();
    return;
  }
  ui.onboardSending = true;
  render();
  try {
    if (intent === 'forgot') {
      await sendPasswordReset(email);
      ui.onboardSent = true;
      ui.authSentKind = 'reset';
      ui.onboardNotice = 'Check your email for a link to set a new password.';
    } else if (intent === 'reset') {
      await updatePassword(ui.authPassword);
      ui.authPassword = '';
      ui.authPassword2 = '';
      ui.authScreen = '';
      toast('Password saved');
    } else if (intent === 'link') {
      await sendMagicLink(email);
      saveAuthProgress();
      ui.onboardSent = true;
      ui.authSentKind = 'link';
      ui.onboardForce = true;
      ui.onboardNotice = 'Check your email for a sign-in link. You can use PepStep while you wait.';
    } else if (intent === 'signup') {
      const result = await signUpWithPassword(email, ui.authPassword);
      saveAuthProgress();
      ui.authPassword = '';
      ui.authPassword2 = '';
      if (result.needsConfirmation) {
        ui.onboardSent = true;
        ui.authSentKind = 'confirm';
        ui.onboardForce = true;
        ui.onboardNotice = 'Check your email to confirm your account.';
      } else {
        finishOnboarding('completed', { home: true });
      }
    } else {
      await signInWithPassword(email, ui.authPassword);
      ui.authPassword = '';
      saveAuthProgress();
      closeOnboarding({ home: true });
    }
  } catch (err) {
    ui.onboardNotice = err.message || 'Something went wrong. Try again.';
  } finally {
    ui.onboardSending = false;
    render();
  }
}

export function render() {
  considerReturningUserPrimer();
  consumePrimer();
  const root = document.getElementById('app');
  if (ui.screen === 'privacy') {
    document.title = 'Privacy policy — PepStep';
    root.innerHTML = renderPrivacy({ fromApp: ui.privacyFromApp });
    return;
  }
  const mode = onboardingMode();
  if (getSyncInfo().passwordRecovery || ui.authScreen === 'reset' || ui.authScreen === 'forgot') {
    document.title = ui.authScreen === 'forgot' && !getSyncInfo().passwordRecovery ? 'Forgot password — PepStep' : 'Set a new password — PepStep';
    root.innerHTML = renderOnboarding({
      panel: getSyncInfo().passwordRecovery || ui.authScreen === 'reset' ? 'reset' : 'forgot',
      notice: ui.onboardNotice,
      sending: ui.onboardSending,
      sent: ui.onboardSent,
      sentKind: ui.authSentKind,
      email: ui.authEmail,
      password: ui.authPassword,
      password2: ui.authPassword2,
      showPassword: ui.authShowPassword,
      showPassword2: ui.authShowPassword2,
      fieldErrors: ui.authErrors,
      privacyHref: privacyHref(isNativeApp()),
    });
    restoreFocus();
    return;
  }
  if (mode === 'wait') {
    document.title = 'PepStep';
    root.innerHTML = renderOnboardingWait();
    return;
  }
  if (mode === 'flow') {
    document.title = 'Welcome — PepStep';
    root.innerHTML = renderOnboarding({
      stepIndex: ui.onboardStep,
      panel: ui.onboardPanel,
      draft: ui.onboardDraft || cloneAnswers(state.onboarding?.answers),
      notice: ui.onboardNotice,
      privacyHref: privacyHref(isNativeApp()),
      sending: ui.onboardSending,
      sent: ui.onboardSent,
      email: ui.authEmail,
      password: ui.authPassword,
      password2: ui.authPassword2,
      showPassword: ui.authShowPassword,
      showPassword2: ui.authShowPassword2,
      fieldErrors: ui.authErrors,
      sentKind: ui.authSentKind,
      edit: ui.onboardEdit,
      plan: ui.onboardPlan,
      startDate: todayISO(),
    });
    restoreFocus();
    return;
  }
  document.title = 'PepStep — Put a Pep in Your Step';
  root.innerHTML = `
    <div class="app-frame">
      ${header()}
      <main class="view">${installBannerHtml()}${viewHtml()}</main>
      ${tabbar()}
      ${renderSheet()}
      <div id="toast" class="toast" ${ui.toast ? '' : 'hidden'}>${esc(ui.toast)}</div>
    </div>
  `;
  restoreFocus();
  mountWheels(root, commitTreadmillField);
  syncHeaderOffset();
  const aiLog = root.querySelector('[data-ai-log]');
  if (aiLog) aiLog.scrollTop = aiLog.scrollHeight;
}

function restoreFocus() {
  const keep = ui._keep;
  if (!keep) return;
  const el = document.querySelector(`[data-keep="${keep}"]`);
  if (el && typeof el.focus === 'function') {
    el.focus();
    if (typeof el.setSelectionRange === 'function' && typeof el.value === 'string') {
      const pos = ui._caret ?? el.value.length;
      try {
        el.setSelectionRange(pos, pos);
      } catch {
        /* ignore */
      }
    }
  }
}

function rememberCaret(target) {
  ui._keep = target.getAttribute('data-keep');
  ui._caret = target.selectionStart;
}

function syncHeaderOffset() {
  const header = document.querySelector('.app-header');
  if (!header) return;
  document.documentElement.style.setProperty('--header-offset', `${header.offsetHeight}px`);
}

function ensureWorkout(dayIso) {
  if (!state.activeWorkout) {
    const day = explicitWorkoutDay(dayIso) || (ui.tab === 'workouts' ? ui.date : todayISO());
    state.activeWorkout = {
      id: uid(),
      name: 'Workout',
      startedAt: Date.now(),
      day,
      exercises: [],
    };
    persist();
  }
  return state.activeWorkout;
}

function setsForExercise(ex, prev) {
  if (ex.log === 'treadmill') return [treadmillBout(prev)];
  const template = { weight: prev?.weight ?? '', reps: prev?.reps ?? '', done: false };
  return [{ ...template }, { ...template }, { ...template }];
}

function addExerciseToWorkout(exerciseId) {
  const ex = findExercise(exerciseId);
  if (!ex) return;
  const w = ensureWorkout();
  if (w.exercises.some((e) => e.exerciseId === ex.id)) {
    toast('Already in this workout');
    ui.workoutView = 'logger';
    ui.tab = 'workouts';
    render();
    return;
  }
  const prev = state.lastSets[ex.id];
  w.exercises.push({
    exerciseId: ex.id,
    name: ex.name,
    bodyPart: ex.bodyPart,
    log: ex.log || 'strength',
    ...(ex.custom ? { custom: true } : {}),
    sets: setsForExercise(ex, prev),
  });
  persist();
  ui.tab = 'workouts';
  ui.workoutView = 'logger';
  toast(`Added ${ex.name}`);
  render();
}

function addExerciseToBuilder(exerciseId) {
  const ex = findExercise(exerciseId);
  if (!ex) return;
  ui.builder.exercises.push({
    exerciseId: ex.id,
    name: ex.name,
    bodyPart: ex.bodyPart,
    log: ex.log,
  });
  ui.workoutView = 'builder';
  ui.builderReturn = 'workout';
  toast(`Added ${ex.name}`);
  render();
}

function generateAiPlan() {
  const picks = BODY_PARTS.map((part) => {
    const pool = exercisesByPart(part.id);
    return pool[Math.floor(Math.random() * pool.length)];
  });
  ui.builder.source = 'ai';
  if (!ui.builder.name) ui.builder.name = 'AI full-coverage plan';
  ui.builder.exercises = picks.map((ex) => ({
    exerciseId: ex.id,
    name: ex.name,
    bodyPart: ex.bodyPart,
  }));
  toast('AI plan covers every body part');
  render();
}

function buildFourMonthPlan() {
  if (activeProgramPlan(state)) {
    toast('You already have a 16-week plan');
    ui.tab = 'workouts';
    ui.workoutView = 'program';
    render();
    return;
  }
  const plan = buildProgramPlan({ startDate: todayISO(), goals: state.goals });
  state.plans = [plan, ...(state.plans || [])];
  persist();
  toast('Your 16-week plan is ready');
  render();
}

function startProgramWorkout() {
  const plan = activeProgramPlan(state);
  if (!plan) {
    toast('Build a plan first');
    return;
  }
  const slot = resolveToday(plan, todayISO());
  if (!slot || slot.kind === 'complete') {
    toast('This plan is finished');
    return;
  }
  if (slot.kind !== 'ready') {
    toast(slot.kind === 'rest' ? 'Rest day. The next session stays queued.' : 'Today’s session is already done.');
    return;
  }
  if (state.activeWorkout) {
    ui.tab = 'workouts';
    ui.workoutView = 'logger';
    ui.sheet = null;
    if (state.activeWorkout.planId === plan.id && state.activeWorkout.programIndex === slot.index) {
      render();
      return;
    }
    toast('Finish the workout in progress first');
    render();
    return;
  }
  const doc = programDoc(plan);
  state.activeWorkout = {
    id: uid(),
    name: slot.dayName || plan.name,
    planId: plan.id,
    programIndex: slot.index,
    programWeek: slot.week,
    programDayName: slot.dayName,
    programGeneration: doc?.generation,
    startedAt: Date.now(),
    day: todayISO(),
    exercises: sessionExercises(slot.exercises, state.lastSets),
  };
  persist();
  ui.tab = 'workouts';
  ui.workoutView = 'logger';
  ui.sheet = null;
  toast('Workout started');
  render();
}

function regenerateFourMonthPlan() {
  const existing = activeProgramPlan(state);
  if (!existing) return;
  const rebuilt = buildProgramPlan({
    startDate: todayISO(),
    goals: state.goals,
    id: existing.id,
    createdAt: existing.createdAt,
  });
  const index = state.plans.findIndex((plan) => plan.id === existing.id);
  if (index >= 0) state.plans[index] = rebuilt;
  else state.plans.unshift(rebuilt);
  persist();
  ui.sheet = null;
  ui.tab = 'home';
  ui.workoutView = 'home';
  toast('A new 16-week plan is ready');
  render();
}

function endFourMonthPlan() {
  const existing = activeProgramPlan(state);
  if (!existing) return;
  state.plans = (state.plans || []).filter((plan) => plan.id !== existing.id);
  persist();
  ui.sheet = null;
  ui.workoutView = 'home';
  toast('Plan ended. Logged workouts stay in history.');
  render();
}

function startPlan(planId) {
  const plan = state.plans.find((p) => p.id === planId);
  if (!plan) return;
  if (programDoc(plan)) {
    startProgramWorkout();
    return;
  }
  state.activeWorkout = {
    id: uid(),
    name: plan.name,
    planId: plan.id,
    startedAt: Date.now(),
    day: todayISO(),
    exercises: (Array.isArray(plan.exercises) ? plan.exercises : []).map((ex) => {
      const cat = findExercise(ex.exerciseId);
      const log = cat?.log || ex.log || (ex.bodyPart === 'cardio' ? 'duration' : 'strength');
      const prev = state.lastSets[ex.exerciseId];
      return {
        exerciseId: ex.exerciseId,
        name: ex.name,
        bodyPart: ex.bodyPart,
        log,
        sets: setsForExercise({ log }, prev),
      };
    }),
  };
  persist();
  ui.tab = 'workouts';
  ui.workoutView = 'logger';
  ui.sheet = null;
  toast('Workout started');
  render();
}

function finishWorkout() {
  const w = state.activeWorkout;
  if (!w) return;
  const day = workoutDay(w) || todayISO();
  const finished = { ...w, finishedAt: Date.now(), day };
  for (const ex of w.exercises || []) {
    if (ex.log === 'treadmill' || isTreadmillBlock(ex)) {
      const bouts = (ex.sets || []).filter((s) => s && s.durationSec != null);
      const lastDone = [...bouts].reverse().find((s) => s.done);
      const bout = lastDone || bouts[bouts.length - 1];
      if (bout) {
        state.lastSets[ex.exerciseId] = {
          kind: 'treadmill',
          incline: bout.incline,
          speed: bout.speed,
          durationSec: bout.durationSec,
          date: day,
          at: Date.now(),
        };
      }
      continue;
    }
    const lastDone = [...(ex.sets || [])].reverse().find((s) => s.done && (s.weight !== '' || s.reps !== ''));
    if (lastDone) {
      state.lastSets[ex.exerciseId] = {
        weight: lastDone.weight,
        reps: lastDone.reps,
        date: day,
      };
    }
  }
  let advanced = false;
  if (w.planId != null && Number.isInteger(w.programIndex)) {
    const plan = (state.plans || []).find((item) => item.id === w.planId);
    advanced = advanceProgram(plan, w.programIndex, w.programGeneration);
  }
  state.workoutHistory = [finished, ...(state.workoutHistory || [])].slice(0, 50);
  state.activeWorkout = null;
  persist();
  ui.sheet = null;
  ui.date = finished.day;
  ui.workoutView = 'home';
  if (advanced) ui.tab = 'home';
  toast(advanced ? 'Workout saved. Next session is queued.' : 'Workout saved');
  render();
}

function val(keep) {
  return document.querySelector(`[data-keep="${keep}"]`)?.value ?? '';
}

function fieldValue(keep) {
  const el = document.querySelector(`[data-keep="${keep}"]`);
  return el ? el.value : null;
}

function captureOpenDraft() {
  const sheet = ui.sheet;
  if (!sheet) return;
  if (sheet.type === 'food') {
    const name = fieldValue('c-name');
    if (name == null) return;
    sheet.draft = {
      ...(sheet.draft || {}),
      name,
      serving: fieldValue('c-serving') ?? '',
      calories: fieldValue('c-cal') ?? '',
      carbs: fieldValue('c-c') ?? '',
      protein: fieldValue('c-p') ?? '',
      fat: fieldValue('c-f') ?? '',
      quantity: fieldValue('c-qty') ?? sheet.draft?.quantity ?? '',
    };
  }
  if (sheet.type === 'custom-exercise') {
    const name = fieldValue('c-name');
    if (name == null) return;
    sheet.draft = { ...sheet.draft, name };
  }
}

function upsertById(list, item) {
  const next = Array.isArray(list) ? list.slice() : [];
  const index = next.findIndex((entry) => entry.id === item.id);
  if (index >= 0) next[index] = item;
  else next.unshift(item);
  return next;
}

function logFood(food, meal, servings = 1) {
  const item = diaryItemFromFood(
    {
      foodId: food.id,
      name: food.name,
      serving: food.serving,
      calories: food.calories,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
      fiber: food.fiber ?? food.micros?.fiber,
      sugar: food.sugar,
      alcohol: food.alcohol,
      micros: food.micros,
    },
    servings,
    uid()
  );
  if (item) day().meals[meal].push(item);
}

function saveCustomFoodFromSheet() {
  captureOpenDraft();
  const sheet = ui.sheet;
  if (!sheet || sheet.type !== 'food' || !sheet.draft) return;
  const draft = sheet.draft;
  const issue = macroIssue(draft);
  const servings = parseServingsInput(draft.id ? 1 : draft.quantity);
  if (issue || !servings.ok) {
    const message = issue || 'How many servings needs a number above 0.';
    ui.sheet = { ...sheet, draft, macroError: message };
    toast(message);
    render();
    return;
  }
  const food = buildCustomFood({
    id: draft.id || `custom-${uid()}`,
    name: draft.name,
    serving: draft.serving,
    calories: draft.calories,
    carbs: draft.carbs,
    protein: draft.protein,
    fat: draft.fat,
  });
  if (!food) {
    ui.sheet = { ...sheet, draft, macroError: 'Name this food first' };
    toast('Name this food first');
    render();
    return;
  }
  state.customFoods = upsertById(state.customFoods, food);
  if (draft.id) {
    persist();
    ui.sheet = { type: 'food', meal: sheet.meal, query: food.name, servings: 1, food: null };
    toast('Food saved');
    render();
    return;
  }
  const meal = sheet.meal;
  logFood(food, meal, servings.value);
  persist();
  ui.sheet = null;
  toast(`Added to ${labelMeal(meal)}`);
  render();
}

function openCustomExerciseSheet({ name = '', purpose = 'log', bodyPart, returnSheet = null, exercise = null }) {
  const kind = exercise ? exerciseKindFromLog(exercise.log) : 'strength';
  const part = exercise?.bodyPart || bodyPart || (kind === 'cardio' ? 'cardio' : 'full-body');
  ui._keep = 'c-name';
  ui._caret = cleanName(exercise?.name || name).length;
  ui.sheet = {
    type: 'custom-exercise',
    purpose,
    id: exercise?.id || null,
    week: returnSheet?.week,
    day: returnSheet?.day,
    index: returnSheet?.index,
    returnSheet,
    returnToLogger:
      !returnSheet &&
      purpose === 'log' &&
      ui.workoutView === 'browse' &&
      ui.browseReturn === 'logger' &&
      Boolean(state.activeWorkout),
    confirmDelete: false,
    draft: {
      name: exercise?.name || name || '',
      kind,
      bodyPart: part,
      partTouched: Boolean(exercise),
    },
  };
}

function closeCustomExerciseSheet() {
  const sheet = ui.sheet;
  if (exerciseFormReturnsToLogger(sheet, state.activeWorkout)) {
    ui.sheet = null;
    ui.tab = 'workouts';
    ui.workoutView = 'logger';
    ui.search = '';
    render();
    return;
  }
  ui.sheet = sheet?.returnSheet || null;
  render();
}

function applyWorkoutBack() {
  const next = workoutBackStep({
    workoutView: ui.workoutView,
    browseReturn: ui.browseReturn,
    builderReturn: ui.builderReturn,
    hasActiveWorkout: Boolean(state.activeWorkout),
  });
  if (!next) return false;
  ui.workoutView = next.workoutView;
  ui.browseReturn = next.browseReturn || ui.browseReturn;
  ui.builderReturn = next.builderReturn || ui.builderReturn;
  ui.search = '';
  render();
  return true;
}

function dismissSheet() {
  if (!ui.sheet || ui.sheet.busy) return;
  stopAiMic();
  if (ui.sheet.type === 'notify-primer') {
    declineDaySurface();
    return;
  }
  if (ui.sheet.type === 'custom-exercise') {
    closeCustomExerciseSheet();
    return;
  }
  ui.sheet = null;
  render();
}

function stepBack() {
  if (ui.sheet?.busy) return true;
  if (onboardingMode() === 'flow') {
    if (!stepOnboardingBack()) {
      if (ui.onboardEdit) {
        closeOnboarding();
        render();
        return true;
      }
      return false;
    }
    render();
    return true;
  }
  if (ui.screen === 'privacy') {
    const fromApp = ui.privacyFromApp;
    ui.screen = 'app';
    ui.privacyFromApp = false;
    if (!isNativeApp() && isPrivacyPath(window.location.pathname)) {
      if (fromApp) history.back();
      else history.pushState({ pepstep: 'app' }, '', '/');
    }
    render();
    return true;
  }
  if (ui.sheet) {
    dismissSheet();
    return true;
  }
  if (ui.tab === 'diary' && ui.diaryPane === 'micros') {
    ui.diaryPane = 'diary';
    render();
    return true;
  }
  if (ui.tab === 'workouts' && ui.workoutView !== 'home') return applyWorkoutBack();
  return false;
}

function saveCustomExerciseFromSheet() {
  captureOpenDraft();
  const sheet = ui.sheet;
  if (!sheet || sheet.type !== 'custom-exercise') return;
  const draft = sheet.draft || {};
  const built = buildCustomExercise({
    id: sheet.id || `custom-ex-${uid()}`,
    name: draft.name,
    kind: draft.kind,
    bodyPart: draft.bodyPart,
  });
  if (!built) {
    toast('Name this exercise first');
    return;
  }
  state.customExercises = upsertById(state.customExercises, built);
  if (sheet.id) {
    persist();
    ui.sheet = sheet.returnSheet || null;
    toast('Exercise saved');
    render();
    return;
  }
  if (sheet.purpose === 'swap') {
    const plan = activeProgramPlan(state);
    const next = swapProgramExercise(plan, {
      weekIndex: sheet.week,
      dayIndex: sheet.day,
      exerciseIndex: sheet.index,
      exerciseId: built.id,
      exercise: built,
    });
    persist();
    if (!next) {
      ui.sheet = sheet.returnSheet || null;
      toast('Saved. Could not swap it into this slot.');
      render();
      return;
    }
    ui.sheet = null;
    toast(`Swapped in ${next.name}`);
    render();
    return;
  }
  if (sheet.purpose === 'video') {
    persist();
    ui.sheet = { type: 'video', id: built.id };
    toast('Exercise saved');
    render();
    return;
  }
  persist();
  ui.sheet = null;
  if (sheet.purpose === 'plan') addExerciseToBuilder(built.id);
  else addExerciseToWorkout(built.id);
}

function exercisePurpose() {
  if (ui.sheet?.type === 'swap-exercise') return 'swap';
  if (ui.workoutView === 'videos') return 'video';
  if (ui.workoutView === 'browse' && ui.builderReturn === 'from-builder') return 'plan';
  return 'log';
}

function closestAction(event) {
  const boundary = event.target.closest?.('[data-stop]');
  let node = event.target;
  while (node && node !== document) {
    if (node.dataset?.act) return node;
    if (boundary && node === boundary) return null;
    node = node.parentElement;
  }
  return null;
}

function stopAiMic() {
  aiListenGen += 1;
  const current = aiListen;
  aiListen = null;
  current?.stop();
  if (ui.sheet?.type === 'ai-chat') ui.sheet.listening = false;
}

function assistantFrom(result, status) {
  return {
    id: uid(),
    role: 'assistant',
    text: result.summary.text,
    detail: result.summary.lines,
    note: result.summary.note,
    status,
    resolved: result.resolved,
    rawText: result.rawText,
    intent: result.intent,
    matches: result.matches,
    mode: result.mode,
    editing: false,
    edited: false,
    undo: null,
  };
}

function rememberAi(result, action) {
  const confidence = action === 'chat' || action === 'refused' || result.resolved?.confidence === 'high' ? 'high' : 'low';
  recordAiEvent(
    {
      rawText: result.rawText,
      parsed: { ...(result.intent || {}), reply: result.summary?.text || result.intent?.reply || null },
      matches: result.matches || {},
      confidence,
      action,
      parser: result.mode,
    },
    { supabase: getSupabase(), userId: getSyncInfo().user?.id }
  ).catch(() => {});
}

function persistChatSheet() {
  const sheet = ui.sheet;
  if (!sheet || sheet.type !== 'ai-chat') return;
  saveChat(sheet.day || todayISO(), sheet.messages || []);
}

function openAiChat() {
  stopAiMic();
  const day = todayISO();
  let messages = loadChat(day);
  if (!messages.length) {
    const copy = checkInCopy(buildCoachContext(state, { today: day, hour: new Date().getHours() }));
    messages = [
      {
        id: uid(),
        role: 'assistant',
        text: copy.text,
        detail: [],
        status: 'info',
        note: "From today's goals on this device.",
      },
    ];
  }
  ui.sheet = { type: 'ai-chat', day, draft: '', messages, listening: false, busy: false };
  persistChatSheet();
  render();
}

function commitResolved(resolved) {
  const applied = applyResolvedLog(state, resolved, { id: uid, now: Date.now(), today: todayISO() });
  persist();
  return applied;
}

function setAiNumber(message, kind, index, value) {
  message.edited = true;
  if (kind === 'food') {
    const food = message.resolved?.foods?.[index];
    if (food) food.servings = value;
    return;
  }
  const exercise = message.resolved?.workout?.exercises?.[index];
  if (!exercise) return;
  const parsed = Number(value);
  const number = value === '' || !Number.isFinite(parsed) ? null : parsed;
  if (kind === 'sets') exercise.sets = number;
  if (kind === 'reps') exercise.reps = number;
  if (kind === 'weight') exercise.weight = number;
  if (number != null) exercise.ambiguousQuantity = false;
}

async function submitAiChat(text) {
  const sheet = ui.sheet;
  if (!sheet || sheet.type !== 'ai-chat' || sheet.busy) return;
  const spoken = String(text ?? val('ai-draft') ?? sheet.draft ?? '').trim();
  if (!spoken) return;
  stopAiMic();
  sheet.draft = '';
  sheet.messages = [...(sheet.messages || []), { id: uid(), role: 'user', text: spoken }];
  sheet.busy = true;
  ui._keep = '';
  render();
  try {
    const result = await interpret(spoken, {
      parser: import.meta.env.VITE_AI_PARSER || '',
      supabase: getSupabase(),
      userId: getSyncInfo().user?.id || '',
      foods: allFoods(),
      exercises: allExercises(),
      searchCatalog: isCloudConfigured() ? searchCatalog : null,
      day: sheet.day || todayISO(),
      today: todayISO(),
      hour: new Date().getHours(),
      state,
      history: (sheet.messages || [])
        .slice(0, -1)
        .slice(-8)
        .map((message) => ({ role: message.role, text: message.text })),
    });
    if (ui.sheet !== sheet) return;
    sheet.busy = false;
    sheet.mode = result.mode;
    if (result.chat) {
      sheet.messages.push(assistantFrom(result, 'info'));
      rememberAi(result, 'chat');
    } else if (result.autoSave) {
      const message = assistantFrom(result, 'saved');
      message.undo = commitResolved(result.resolved);
      sheet.messages.push(message);
      rememberAi(result, 'saved');
    } else if (result.resolved.savable) {
      sheet.messages.push(assistantFrom(result, 'check'));
    } else {
      sheet.messages.push(assistantFrom(result, result.resolved.intentKind === 'refuse' ? 'refused' : 'info'));
      rememberAi(result, result.resolved.intentKind === 'refuse' ? 'refused' : 'dismissed');
    }
  } catch {
    if (ui.sheet !== sheet) return;
    sheet.busy = false;
    sheet.messages.push({
      id: uid(),
      role: 'assistant',
      text: 'That did not go through. Try the sentence again.',
      detail: [],
      status: 'info',
    });
  }
  persistChatSheet();
  render();
}

function confirmAi(id) {
  const sheet = ui.sheet;
  const message = sheet?.messages?.find((item) => item.id === id);
  if (!message?.resolved || message.status === 'saved') return;
  message.undo = commitResolved(message.resolved);
  message.status = 'saved';
  message.editing = false;
  message.detail = summarize(message.resolved).lines;
  message.text = message.edited ? 'Saved your edits.' : 'Saved.';
  rememberAi(message, message.edited ? 'edited' : 'confirmed');
  persistChatSheet();
  render();
}

function undoAi(id) {
  const message = ui.sheet?.messages?.find((item) => item.id === id);
  if (!message?.undo) return;
  undoResolvedLog(state, message.undo);
  persist();
  rememberAi(message, 'undone');
  message.undo = null;
  message.status = 'undone';
  message.text = 'Removed that log.';
  message.detail = [];
  persistChatSheet();
  render();
}

function startAiMic() {
  if (ui.sheet?.type !== 'ai-chat' || ui.sheet.busy) return;
  if (!speechSupport()) {
    toast('Voice needs Chrome for this preview. Type it instead. The iPhone and Android apps will use on-device speech.');
    return;
  }
  if (aiListen) {
    stopAiMic();
    render();
    return;
  }
  const gen = ++aiListenGen;
  ui.sheet.listening = true;
  render();
  aiListen = listenOnce({
    onPartial(text) {
      if (gen !== aiListenGen || ui.sheet?.type !== 'ai-chat') return;
      ui.sheet.draft = text;
      const field = document.querySelector('[data-keep="ai-draft"]');
      if (field) field.value = text;
    },
    onFinal(text) {
      if (gen !== aiListenGen || ui.sheet?.type !== 'ai-chat') return;
      aiListen = null;
      ui.sheet.listening = false;
      ui.sheet.draft = text;
      submitAiChat(text);
    },
    onEnd() {
      if (gen !== aiListenGen || ui.sheet?.type !== 'ai-chat') return;
      aiListen = null;
      if (!ui.sheet.listening) return;
      ui.sheet.listening = false;
      if (!ui.sheet.busy) render();
    },
    onError() {
      if (gen !== aiListenGen) return;
      aiListen = null;
      if (ui.sheet?.type === 'ai-chat') ui.sheet.listening = false;
      toast('Voice did not start. Type it instead.');
      render();
    },
  });
}

function onClick(event) {
  if (swallowClick) {
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const clickInsideSheet = Boolean(event.target.closest?.('[data-stop]'));
  if (isGhostSheetDismiss(touchInsideSheet, clickInsideSheet)) {
    const replay = pendingSheetControl;
    clearSheetTouch();
    if (replay?.isConnected) replay.click();
    return;
  }
  clearSheetTouch();
  captureOpenDraft();
  const overlay = event.target.closest('.overlay');
  const stop = event.target.closest('[data-stop]');
  if (overlay && !stop) {
    dismissSheet();
    return;
  }

  // A tap on a field must focus it. preventDefault on this click is what stops iOS from doing that.
  if (event.target.closest?.('input, textarea, select')) return;

  const btn = closestAction(event);
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'open-privacy' && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) {
    return;
  }

  const actions = {
    tab() {
      const next = btn.dataset.tab;
      if (next === 'workouts' && workoutsTabResets(ui)) {
        ui.sheet = null;
        ui.workoutView = 'home';
        ui.search = '';
        ui.browseReturn = 'home';
      }
      ui.tab = next;
      if (next !== 'diary') ui.diaryPane = 'diary';
      render();
    },
    'go-diary'() {
      ui.tab = 'diary';
      ui.date = todayISO();
      ui.diaryPane = 'diary';
      render();
    },
    'go-workouts'() {
      ui.tab = 'workouts';
      ui.sheet = null;
      ui.workoutView = 'home';
      ui.search = '';
      ui.browseReturn = 'home';
      render();
    },
    'go-more'() {
      ui.tab = 'more';
      render();
    },
    'go-diary-date'() {
      ui.tab = 'diary';
      ui.date = btn.dataset.date || todayISO();
      render();
    },
    'open-ai-chat'() {
      openAiChat();
    },
    'ai-send'() {
      submitAiChat();
    },
    'ai-mic'() {
      startAiMic();
    },
    'ai-confirm'() {
      confirmAi(btn.dataset.id);
    },
    'ai-edit'() {
      const message = ui.sheet?.messages?.find((item) => item.id === btn.dataset.id);
      if (!message) return;
      message.editing = true;
      render();
    },
    'ai-undo'() {
      undoAi(btn.dataset.id);
    },
    'home-log-food'() {
      ui.tab = 'diary';
      ui.date = todayISO();
      ui.sheet = { type: 'food', meal: firstEmptyMeal(getDay(state, ui.date)), query: '', servings: 1, food: null };
      render();
    },
    'home-open-meal'() {
      ui.tab = 'diary';
      ui.date = todayISO();
      const meal = btn.dataset.meal;
      const items = getDay(state, ui.date).meals?.[meal] || [];
      if (!items.length) {
        ui.sheet = { type: 'food', meal, query: '', servings: 1, food: null };
      }
      render();
    },
    'date-prev'() {
      ui.date = addDays(ui.date, -1);
      render();
    },
    'date-next'() {
      ui.date = addDays(ui.date, 1);
      render();
    },
    'date-today'() {
      ui.date = todayISO();
      render();
    },
    'set-water'() {
      const n = Number(btn.dataset.n);
      const current = day().water || 0;
      day().water = current === n ? n - 1 : n;
      persist();
      render();
    },
    'open-goals'() {
      ui.sheet = { type: 'goals' };
      render();
    },
    'open-micro-report'() {
      ui.tab = 'diary';
      ui.diaryPane = 'micros';
      render();
    },
    'close-micro-report'() {
      ui.diaryPane = 'diary';
      render();
    },
    'open-nutrient'() {
      ui.sheet = { type: 'nutrient', nutrientId: btn.dataset.id, draft: {} };
      render();
    },
    'edit-highlighted'() {
      ui.sheet = { type: 'highlights' };
      render();
    },
    'toggle-highlight'() {
      state.microPrefs = toggleHighlighted(state.microPrefs, btn.dataset.id);
      persist();
      render();
    },
    'save-micro-target'() {
      const id = btn.dataset.id;
      const custom = Boolean(document.querySelector('[data-act="toggle-custom-target"]')?.checked);
      const min = document.querySelector('#micro-min')?.value;
      const max = document.querySelector('#micro-max')?.value;
      state.microPrefs = setCustomTarget(normalizeMicroPrefs(state.microPrefs), id, { custom, min, max });
      persist();
      ui.sheet = { type: 'nutrient', nutrientId: id, draft: {} };
      toast(custom ? 'Custom targets saved' : 'Using reference targets');
      render();
    },
    noop() {},
    'open-food'() {
      ui.sheet = { type: 'food', meal: btn.dataset.meal, query: '', servings: 1, food: null };
      render();
    },
    'close-sheet'() {
      if (ui.sheet?.busy) return;
      ui.sheet = null;
      render();
    },
    'open-privacy'() {
      ui.sheet = null;
      ui.privacyFromApp = true;
      ui.screen = 'privacy';
      if (!isNativeApp() && !isPrivacyPath(window.location.pathname)) {
        history.pushState({ pepstep: 'privacy' }, '', '/privacy');
      }
      render();
    },
    'close-privacy'() {
      stepBack();
    },
    'pick-food'() {
      const food =
        (ui.sheet.results || []).find((item) => item.id === btn.dataset.id) ||
        allFoods().find((item) => item.id === btn.dataset.id);
      if (!food) return;
      ui.sheet = { ...ui.sheet, food: foodWithPortion(food, food.portionIndex || 0), servings: 1 };
      render();
    },
    'pick-portion'() {
      if (!ui.sheet?.food) return;
      ui.sheet = { ...ui.sheet, food: foodWithPortion(ui.sheet.food, btn.dataset.index) };
      render();
    },
    'food-back'() {
      ui.sheet = { ...ui.sheet, food: null };
      render();
    },
    'confirm-food'() {
      const food = ui.sheet.food;
      if (!food) return;
      const meal = ui.sheet.meal;
      const servings = Math.max(0.1, num(ui.sheet.servings, 1));
      logFood({ ...food, name: loggedFoodName(food) }, meal, servings);
      persist();
      ui.sheet = null;
      toast(`Added to ${labelMeal(meal)}`);
      render();
    },
    'start-custom-food'() {
      if (ui.sheet?.type !== 'food') return;
      const name = btn.dataset.name || ui.sheet.query || '';
      ui._keep = 'c-name';
      ui._caret = cleanName(name).length;
      ui.sheet = {
        ...ui.sheet,
        food: null,
        confirmDelete: false,
        draft: { name, serving: '', calories: '', carbs: '', protein: '', fat: '', quantity: '1' },
        macroError: '',
      };
      render();
    },
    'edit-custom-food'() {
      if (ui.sheet?.type !== 'food') return;
      const food = normalizeCustomFoodList(state.customFoods).find((item) => item.id === btn.dataset.id);
      if (!food) return;
      ui._keep = 'c-name';
      ui._caret = food.name.length;
      ui.sheet = {
        ...ui.sheet,
        food: null,
        confirmDelete: false,
        draft: {
          id: food.id,
          name: food.name,
          nameTouched: true,
          serving: food.serving || '',
          calories: String(food.calories ?? 0),
          carbs: String(food.carbs ?? 0),
          protein: String(food.protein ?? 0),
          fat: String(food.fat ?? 0),
        },
      };
      render();
    },
    'food-draft-back'() {
      if (ui.sheet?.type !== 'food') return;
      ui.sheet = { type: 'food', meal: ui.sheet.meal, query: ui.sheet.query || '', servings: 1, food: null };
      render();
    },
    'save-custom'() {
      saveCustomFoodFromSheet();
    },
    'delete-custom-food'() {
      const id = ui.sheet?.draft?.id;
      if (!id) return;
      state.customFoods = (state.customFoods || []).filter((food) => food.id !== id);
      persist();
      ui.sheet = { type: 'food', meal: ui.sheet.meal, query: ui.sheet.query || '', servings: 1, food: null };
      toast('Removed from your foods');
      render();
    },
    'save-goals'() {
      state.goals = {
        calories: Math.max(1, Math.round(num(val('g-cal'), state.goals.calories))),
        carbs: Math.max(0, Math.round(num(val('g-c'), state.goals.carbs))),
        protein: Math.max(0, Math.round(num(val('g-p'), state.goals.protein))),
        fat: Math.max(0, Math.round(num(val('g-f'), state.goals.fat))),
        waterCups: Math.min(16, Math.max(1, Math.round(num(val('g-w'), state.goals.waterCups)))),
      };
      persist();
      ui.sheet = null;
      toast('Goals updated');
      render();
    },
    'edit-entry'() {
      const item = day().meals[btn.dataset.meal].find((i) => i.id === btn.dataset.id);
      if (!item) return;
      ui.sheet = { type: 'entry', meal: btn.dataset.meal, item: { ...item } };
      render();
    },
    'save-entry'() {
      const list = day().meals[ui.sheet.meal];
      const idx = list.findIndex((i) => i.id === ui.sheet.item.id);
      if (idx >= 0) list[idx] = { ...list[idx], servings: Math.max(0.1, num(ui.sheet.item.servings, 1)) };
      persist();
      ui.sheet = null;
      toast('Entry updated');
      render();
    },
    'delete-entry'() {
      const list = day().meals[ui.sheet.meal];
      state.diary[ui.date].meals[ui.sheet.meal] = list.filter((i) => i.id !== ui.sheet.item.id);
      persist();
      ui.sheet = null;
      toast('Removed');
      render();
    },
    'workout-home'() {
      applyWorkoutBack();
    },
    'start-workout'() {
      const requested = explicitWorkoutDay(btn.dataset.day) || (ui.tab === 'workouts' ? ui.date : todayISO());
      if (state.activeWorkout && workoutDay(state.activeWorkout) !== requested) {
        toast('Finish the workout in progress first');
        ui.tab = 'workouts';
        ui.workoutView = 'logger';
        ui.sheet = null;
        render();
        return;
      }
      ensureWorkout(requested);
      ui.tab = 'workouts';
      ui.workoutView = 'logger';
      ui.sheet = null;
      render();
    },
    'open-logger'() {
      ensureWorkout();
      ui.tab = 'workouts';
      ui.workoutView = 'logger';
      ui.sheet = null;
      render();
    },
    'open-browse'() {
      ui.browseReturn = ui.workoutView === 'logger' ? 'logger' : 'home';
      ui.builderReturn = 'workout';
      ui.workoutView = 'browse';
      ui.search = '';
      render();
    },
    'open-plans'() {
      ui.workoutView = 'plans';
      render();
    },
    'open-builder'() {
      ui.builder = { name: '', exercises: [], source: 'diy' };
      ui.workoutView = 'builder';
      render();
    },
    'open-videos'() {
      ui.workoutView = 'videos';
      ui.search = '';
      render();
    },
    'set-part'() {
      ui.browsePart = btn.dataset.part;
      render();
    },
    'add-exercise'() {
      if (ui.workoutView === 'browse' && ui.builderReturn === 'from-builder') {
        addExerciseToBuilder(btn.dataset.id);
        return;
      }
      addExerciseToWorkout(btn.dataset.id);
    },
    'builder-browse'() {
      ui.builderReturn = 'from-builder';
      ui.browseReturn = 'home';
      ui.workoutView = 'browse';
      ui.search = '';
      render();
    },
    'builder-source'() {
      ui.builder.source = btn.dataset.source;
      render();
    },
    'builder-remove'() {
      ui.builder.exercises.splice(Number(btn.dataset.i), 1);
      render();
    },
    'ai-generate'() {
      generateAiPlan();
    },
    'save-plan'() {
      const missing = missingParts(ui.builder.exercises);
      if (missing.length) {
        toast('Cover every body part first');
        return;
      }
      const name = (val('plan-name') || ui.builder.name || 'Full coverage plan').trim();
      state.plans.unshift({
        id: uid(),
        name,
        source: ui.builder.source,
        exercises: ui.builder.exercises.slice(),
        createdAt: Date.now(),
      });
      persist();
      ui.workoutView = 'plans';
      toast('Plan saved');
      render();
    },
    'start-plan'() {
      startPlan(btn.dataset.id);
    },
    'build-program'() {
      buildFourMonthPlan();
    },
    'start-program'() {
      startProgramWorkout();
    },
    'open-program'() {
      ui.tab = 'workouts';
      ui.workoutView = 'program';
      ui.sheet = null;
      render();
    },
    'regenerate-program'() {
      ui.sheet = { type: 'confirm-regenerate' };
      render();
    },
    'confirm-regenerate'() {
      regenerateFourMonthPlan();
    },
    'end-program'() {
      ui.sheet = { type: 'confirm-end-program' };
      render();
    },
    'confirm-end-program'() {
      endFourMonthPlan();
    },
    'swap-exercise'() {
      const plan = activeProgramPlan(state);
      const week = Number(btn.dataset.week);
      const day = Number(btn.dataset.day);
      const index = Number(btn.dataset.i);
      const current = programDoc(plan)?.weeks?.[week]?.days?.[day]?.exercises?.[index];
      ui.sheet = {
        type: 'swap-exercise',
        week,
        day,
        index,
        part: current?.bodyPart || 'chest',
        query: '',
      };
      render();
    },
    'swap-part'() {
      if (ui.sheet?.type !== 'swap-exercise') return;
      ui.sheet = { ...ui.sheet, part: btn.dataset.part, query: '' };
      ui.search = '';
      render();
    },
    'pick-swap'() {
      if (ui.sheet?.type !== 'swap-exercise') return;
      const plan = activeProgramPlan(state);
      const chosen = findExercise(btn.dataset.id);
      const next = swapProgramExercise(plan, {
        weekIndex: ui.sheet.week,
        dayIndex: ui.sheet.day,
        exerciseIndex: ui.sheet.index,
        exerciseId: btn.dataset.id,
        exercise: chosen,
      });
      if (!next) {
        toast('Could not swap that exercise');
        return;
      }
      persist();
      ui.sheet = null;
      toast(`Swapped in ${next.name}`);
      render();
    },
    'delete-plan'() {
      state.plans = state.plans.filter((p) => p.id !== btn.dataset.id);
      persist();
      toast('Plan deleted');
      render();
    },
    'add-set'() {
      const ex = state.activeWorkout.exercises[Number(btn.dataset.ei)];
      if (ex.log === 'treadmill' || isTreadmillBlock(ex)) {
        ex.sets.push(treadmillBout(ex.sets[ex.sets.length - 1]));
      } else {
        const last = ex.sets[ex.sets.length - 1] || { weight: '', reps: '', done: false };
        ex.sets.push({ weight: last.weight, reps: last.reps, done: false });
      }
      persist();
      render();
    },
    'toggle-set'() {
      const set = state.activeWorkout.exercises[Number(btn.dataset.ei)].sets[Number(btn.dataset.si)];
      set.done = !set.done;
      persist();
      render();
    },
    'remove-exercise'() {
      state.activeWorkout.exercises.splice(Number(btn.dataset.ei), 1);
      persist();
      render();
    },
    'finish-workout'() {
      ui.sheet = { type: 'confirm-finish' };
      render();
    },
    'confirm-finish'() {
      finishWorkout();
    },
    'play-video'() {
      ui.sheet = { type: 'video', id: btn.dataset.id };
      render();
    },
    'edit-onboarding'() {
      ui.onboardForce = true;
      ui.onboardEdit = 'calories';
      ui.onboardStep = stepIndex('age');
      ui.onboardPanel = '';
      ui.onboardPlan = null;
      ui.onboardDraft = cloneAnswers(state.onboarding?.answers);
      ui.onboardNotice = '';
      ui.onboardSending = false;
      ui.onboardSent = false;
      ui.sheet = null;
      render();
    },
    'rebuild-plan'() {
      ui.onboardForce = true;
      ui.onboardEdit = 'plan';
      ui.onboardStep = stepIndex('train-goal');
      ui.onboardPanel = '';
      ui.onboardPlan = null;
      ui.onboardDraft = { ...cloneAnswers(state.onboarding?.answers), wantPlan: 'yes' };
      ui.onboardNotice = '';
      ui.onboardSending = false;
      ui.onboardSent = false;
      ui.sheet = null;
      render();
    },
    'onboard-back'() {
      if (ui.authScreen === 'forgot') {
        ui.authScreen = '';
        ui.onboardSent = false;
        ui.authSentKind = '';
        ui.onboardNotice = '';
        render();
        return;
      }
      if (!stepOnboardingBack() && ui.onboardEdit) closeOnboarding();
      render();
    },
    'onboard-skip'() {
      latchOnboarding();
      const step = currentOnboardStep();
      const planSteps = ['train-goal', 'experience', 'plan-days', 'session', 'equipment', 'cardio', 'skip-moves'];
      if (planSteps.includes(step.id)) {
        advanceOnboarding();
        render();
        return;
      }
      if (ui.onboardEdit) {
        closeOnboarding();
        render();
        return;
      }
      finishOnboarding(isOnboardingSettled(state.onboarding) ? state.onboarding.status : 'skipped', { home: true });
      render();
    },
    'onboard-leave'() {
      latchOnboarding();
      finishOnboarding(ensureOnboardDraft().calorieTarget ? 'completed' : 'skipped', { home: true });
      render();
    },
    'onboard-new'() {
      latchOnboarding();
      ui.onboardPanel = '';
      ui.onboardSent = false;
      ui.onboardNotice = '';
      ui.onboardStep = stepIndex('age');
      render();
    },
    'onboard-go-signin'() {
      latchOnboarding();
      ui.onboardPanel = 'signin';
      ui.onboardSent = false;
      ui.onboardNotice = '';
      render();
    },
    'onboard-next'() {
      latchOnboarding();
      advanceOnboarding();
      render();
    },
    'onboard-units'() {
      latchOnboarding();
      ui.onboardDraft = switchUnits(captureOnboardFields(), btn.dataset.unit);
      render();
    },
    'onboard-plan'() {
      latchOnboarding();
      const draft = ensureOnboardDraft();
      draft.wantPlan = btn.dataset.id === 'yes' ? 'yes' : 'no';
      ui.onboardDraft = draft;
      goToStep(draft.wantPlan === 'yes' ? 'train-goal' : 'signup');
      render();
    },
    'onboard-skip-move'() {
      latchOnboarding();
      const draft = ensureOnboardDraft();
      draft.skipMoves = toggleSkipMove(draft.skipMoves, btn.dataset.id);
      ui.onboardDraft = draft;
      render();
    },
    'onboard-option'() {
      latchOnboarding();
      const step = currentOnboardStep();
      const draft = ensureOnboardDraft();
      const id = btn.dataset.id;
      if (step.id === 'sex') draft.sex = id;
      else if (step.id === 'activity') draft.activity = id;
      else if (step.id === 'exercise') draft.exerciseDays = id;
      else if (step.id === 'goal') draft.goal = id;
      else if (step.id === 'pace') draft.pace = Number(id);
      else if (step.id === 'train-goal') draft.trainGoal = id;
      else if (step.id === 'experience') draft.experience = id;
      else if (step.id === 'plan-days') draft.planDays = Number(id);
      else if (step.id === 'session') draft.sessionMinutes = Number(id);
      else if (step.id === 'equipment') draft.equipment = id;
      else if (step.id === 'cardio') draft.cardio = id;
      ui.onboardDraft = draft;
      advanceOnboarding();
      render();
    },
    'onboard-enter'() {
      const inFlow = ui.onboardForce || ui.onboardPanel || onboardingMode() === 'flow';
      ui.onboardSent = false;
      ui.authSentKind = '';
      ui.authScreen = '';
      ui.onboardNotice = '';
      if (inFlow && !getSyncInfo().passwordRecovery) {
        finishOnboarding(ensureOnboardDraft().calorieTarget ? 'completed' : 'skipped', { home: true });
      } else {
        ui.onboardPanel = '';
      }
      render();
    },
    'onboard-forgot'() {
      latchOnboarding();
      ui.onboardPanel = 'forgot';
      ui.authScreen = onboardingMode() === 'flow' ? '' : 'forgot';
      ui.onboardSent = false;
      ui.authSentKind = '';
      ui.onboardNotice = '';
      render();
    },
    'onboard-email-link'() {
      submitOnboardAuth('link');
    },
    'toggle-password'() {
      if (btn.dataset.which === 'auth-password2') ui.authShowPassword2 = !ui.authShowPassword2;
      else ui.authShowPassword = !ui.authShowPassword;
      render();
    },
    'more-forgot'() {
      ui.authScreen = 'forgot';
      ui.onboardSent = false;
      ui.authSentKind = '';
      ui.onboardNotice = '';
      render();
    },
    'more-email-link'() {
      submitOnboardAuth('link');
    },
    'start-custom-exercise'() {
      const fromSwap = ui.sheet?.type === 'swap-exercise';
      const purpose = exercisePurpose();
      openCustomExerciseSheet({
        name: btn.dataset.name || '',
        purpose,
        bodyPart: fromSwap ? ui.sheet.part : ui.browsePart,
        returnSheet: fromSwap ? { ...ui.sheet } : null,
      });
      render();
    },
    'edit-custom-exercise'() {
      const exercise = normalizeCustomExerciseList(state.customExercises).find((item) => item.id === btn.dataset.id);
      if (!exercise) return;
      const fromSwap = ui.sheet?.type === 'swap-exercise';
      openCustomExerciseSheet({
        purpose: exercisePurpose(),
        bodyPart: exercise.bodyPart,
        returnSheet: fromSwap ? { ...ui.sheet } : null,
        exercise,
      });
      render();
    },
    'close-custom-exercise'() {
      closeCustomExerciseSheet();
    },
    'custom-kind'() {
      if (ui.sheet?.type !== 'custom-exercise') return;
      const kind = btn.dataset.kind === 'cardio' ? 'cardio' : 'strength';
      const draft = { ...(ui.sheet.draft || {}), kind };
      if (!draft.partTouched) {
        draft.bodyPart = kind === 'cardio' ? 'cardio' : ui.sheet.returnSheet?.part || ui.browsePart || 'full-body';
      }
      ui.sheet = { ...ui.sheet, draft, confirmDelete: false };
      render();
    },
    'custom-part'() {
      if (ui.sheet?.type !== 'custom-exercise') return;
      const draft = { ...(ui.sheet.draft || {}), bodyPart: btn.dataset.part, partTouched: true };
      ui.sheet = { ...ui.sheet, draft, confirmDelete: false };
      render();
    },
    'save-custom-exercise'() {
      saveCustomExerciseFromSheet();
    },
    'ask-delete-custom'() {
      if (!ui.sheet) return;
      ui.sheet = { ...ui.sheet, confirmDelete: true };
      render();
    },
    'cancel-delete-custom'() {
      if (!ui.sheet) return;
      ui.sheet = { ...ui.sheet, confirmDelete: false };
      render();
    },
    'delete-custom-exercise'() {
      const id = ui.sheet?.id;
      if (!id) return;
      state.customExercises = (state.customExercises || []).filter((exercise) => exercise.id !== id);
      persist();
      ui.sheet = ui.sheet.returnSheet || null;
      toast('Removed from your exercises');
      render();
    },
    'reset-data'() {
      ui.sheet = { type: 'confirm-reset' };
      render();
    },
    'delete-account'() {
      if (!getSyncInfo().user) return;
      ui.sheet = { type: 'confirm-delete-account' };
      render();
    },
    'delete-account-continue'() {
      ui.sheet = { type: 'confirm-delete-account-final', error: '', busy: false };
      render();
    },
    async 'confirm-delete-account'() {
      if (!getSyncInfo().user || ui.sheet?.busy) return;
      ui.sheet = { type: 'confirm-delete-account-final', error: '', busy: true };
      render();
      try {
        await deleteOwnAccount();
      } catch (err) {
        ui.sheet = {
          type: 'confirm-delete-account-final',
          error: err.message || 'Could not delete account',
          busy: false,
        };
        render();
        return;
      }
      await endLocalSession();
      clearLocalState();
      clearLocalAiLog();
      clearChat();
      clearHealthDeviceCache();
      await resetDaySurface();
      ui.primerQueued = false;
      state = defaultState();
      resetOnboardUi();
      ui.sheet = null;
      ui.tab = 'more';
      ui.screen = 'app';
      ui.privacyFromApp = false;
      ui.date = todayISO();
      ui.workoutView = 'home';
      ui.search = '';
      ui.authEmail = '';
      ui.builder = { name: '', exercises: [], source: 'diy' };
      ui.accountNotice =
        'Your PepStep account was deleted. Synced diary and workout data was removed, and PepStep data on this device was cleared.';
      toast('Account deleted', 5000);
      render();
    },
    async 'confirm-reset'() {
      try {
        if (getSyncInfo().user) await clearCloudData();
      } catch (err) {
        toast(err.message || 'Could not clear cloud data');
        return;
      }
      clearLocalState();
      clearLocalAiLog();
      clearChat();
      await resetDaySurface();
      ui.primerQueued = false;
      state = defaultState();
      resetOnboardUi();
      ui.sheet = null;
      ui.tab = 'home';
      ui.date = todayISO();
      ui.workoutView = 'home';
      toast(getSyncInfo().user ? 'Local and cloud data cleared' : 'Local data cleared');
      render();
    },
    async 'send-magic-link'() {
      const email = (val('auth-email') || ui.authEmail || '').trim();
      ui.authEmail = email;
      try {
        toast('Sending link…');
        await sendMagicLink(email);
        toast('Check your email for a sign-in link');
      } catch (err) {
        toast(err.message || 'Could not send link');
      }
    },
    async 'sign-out'() {
      try {
        await signOut();
        toast('Signed out — data stays on this device');
        render();
      } catch (err) {
        toast(err.message || 'Could not sign out');
      }
    },
    'dismiss-a2hs'() {
      dismissA2hs();
      render();
    },
    'notify-later'() {
      declineDaySurface();
    },
    async 'notify-allow'() {
      await acceptDaySurface();
    },
    async 'toggle-day-surface'() {
      if (readDayPrefs().enabled) {
        writeDayPrefs(applyChoice(readDayPrefs(), 'off'));
        await stopDaySurface();
        render();
        return;
      }
      if (enableLockScreenAction(currentOsStatus()) === 'settings') {
        toast('Turn notifications on in Settings, then try again.');
        render();
        return;
      }
      await acceptDaySurface();
    },
    async 'toggle-health'() {
      const health = getHealthSnapshot();
      const connect = health.provider === 'health-connect';
      try {
        if (health.enabled) {
          await disconnectHealth();
          toast(connect ? 'Health Connect hidden on this phone' : 'Apple Health hidden on this iPhone');
        } else {
          toast(connect ? 'Opening Health Connect…' : 'Opening Apple Health…');
          await connectHealth();
          toast(connect ? 'Health Connect connected' : 'Apple Health connected');
        }
      } catch (err) {
        toast(err.message || (connect ? 'Could not update Health Connect' : 'Could not update Apple Health'));
      }
      render();
    },
    async 'sync-now'() {
      try {
        await syncNow();
        toast(getSyncInfo().status === 'error' ? getSyncInfo().error || 'Sync failed' : 'Synced');
      } catch (err) {
        toast(err.message || 'Sync failed');
      }
    },
  };

  if (actions[act]) {
    event.preventDefault();
    const result = actions[act]();
    if (result && typeof result.then === 'function') {
      result.catch((err) => toast(err.message || 'Something went wrong'));
    }
  }
}

function onInput(event) {
  const el = event.target;
  if (el.matches('[data-keep]')) rememberCaret(el);

  const act = el.dataset.act;
  if (act === 'toggle-custom-target' && ui.sheet?.type === 'nutrient') {
    const custom = Boolean(el.checked);
    ui.sheet = {
      ...ui.sheet,
      draft: {
        ...(ui.sheet.draft || {}),
        custom,
        min: document.querySelector('#micro-min')?.value,
        max: document.querySelector('#micro-max')?.value,
      },
    };
    render();
    return;
  }
  if (act === 'food-query') {
    captureOpenDraft();
    if (ui.sheet?.draft && !ui.sheet.draft.nameTouched && !ui.sheet.draft.id) {
      ui.sheet.draft.name = el.value;
    }
    ui.sheet.query = el.value;
    ui.sheet.remote = [];
    ui.sheet.barcodeHit = null;
    ui.sheet.barcodeStatus = '';
    rememberCaret(el);
    scheduleCatalogSearch();
    render();
    return;
  }
  if (act === 'food-barcode') {
    ui.sheet.barcode = el.value;
    rememberCaret(el);
    scheduleBarcodeLookup();
    render();
    return;
  }
  if (ui.sheet?.type === 'food' && el.dataset.keep === 'c-name') {
    ui.sheet.draft = { ...(ui.sheet.draft || {}), name: el.value, nameTouched: true };
    return;
  }
  if (act === 'food-servings') {
    ui.sheet.servings = el.value;
    rememberCaret(el);
    render();
    return;
  }
  if (act === 'entry-servings') {
    ui.sheet.item.servings = el.value;
    return;
  }
  if (act === 'search') {
    ui.search = el.value;
    rememberCaret(el);
    render();
    return;
  }
  if (act === 'plan-name') {
    ui.builder.name = el.value;
    return;
  }
  if (act === 'swap-query' && ui.sheet?.type === 'swap-exercise') {
    ui.sheet.query = el.value;
    rememberCaret(el);
    render();
    return;
  }
  if (act === 'auth-email') {
    ui.authEmail = el.value;
    return;
  }
  if (act === 'auth-password' || act === 'auth-password2') {
    if (act === 'auth-password') ui.authPassword = el.value;
    else ui.authPassword2 = el.value;
    const next =
      act === 'auth-password' && el.value && el.value.length < 8
        ? 'Use at least 8 characters.'
        : act === 'auth-password2' && el.value && el.value !== ui.authPassword
          ? 'Those passwords do not match.'
          : '';
    const key = act === 'auth-password' ? 'password' : 'confirm';
    if ((ui.authErrors[key] || '') !== next) {
      ui.authErrors = { ...ui.authErrors, [key]: next };
      rememberCaret(el);
      render();
    }
    return;
  }
  if (act === 'onboard-age' || act === 'onboard-ft' || act === 'onboard-in' || act === 'onboard-cm' || act === 'onboard-weight') {
    captureOnboardFields();
    return;
  }
  if (act === 'ai-draft') {
    if (ui.sheet?.type === 'ai-chat') ui.sheet.draft = el.value;
    return;
  }
  if (act === 'ai-food-servings' || act === 'ai-ex-sets' || act === 'ai-ex-reps' || act === 'ai-ex-weight') {
    const message = [...(ui.sheet?.messages || [])].reverse().find((item) => item.editing);
    if (!message) return;
    const kind = act === 'ai-food-servings' ? 'food' : act === 'ai-ex-sets' ? 'sets' : act === 'ai-ex-reps' ? 'reps' : 'weight';
    setAiNumber(message, kind, Number(el.dataset.index), el.value);
    return;
  }
  if (act === 'set-field') {
    const ex = state.activeWorkout?.exercises[Number(el.dataset.ei)];
    const set = ex?.sets[Number(el.dataset.si)];
    if (!set) return;
    set[el.dataset.field] = el.value;
    persist();
  }
}

function commitTreadmillField({ ei, si, field, value }) {
  const set = state.activeWorkout?.exercises?.[ei]?.sets?.[si];
  if (!set || !isTreadmillBlock(state.activeWorkout.exercises[ei])) return;
  const n = Number(value);
  if (!Number.isFinite(n)) return;
  if (field === 'incline' || field === 'speed') {
    if (Number(set[field]) === n) return;
    set[field] = n;
  } else if (field === 'minutes' || field === 'seconds') {
    const parts = splitDuration(set.durationSec);
    const minutes = field === 'minutes' ? n : parts.minutes;
    const seconds = field === 'seconds' ? n : parts.seconds;
    const next = minutes * 60 + seconds;
    if (next === Number(set.durationSec)) return;
    set.durationSec = next;
  } else {
    return;
  }
  set.kind = 'treadmill';
  persist();
  const readout = document.querySelector(`[data-bout-readout="${ei}-${si}"]`);
  if (readout) readout.textContent = formatBout(set);
}

function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.matches('[data-onboard-auth]')) {
    event.preventDefault();
    const intent = form.getAttribute('data-intent') || 'signup';
    submitOnboardAuth(intent).catch((err) => {
      ui.onboardSending = false;
      ui.onboardNotice = err.message || 'Could not send the link';
      render();
    });
    return;
  }
  if (form.matches('[data-custom-food]')) {
    event.preventDefault();
    saveCustomFoodFromSheet();
    return;
  }
  if (form.matches('[data-custom-exercise]')) {
    event.preventDefault();
    saveCustomExerciseFromSheet();
    return;
  }
  if (!form.matches('[data-auth-form]')) return;
  event.preventDefault();
  const email = (val('auth-email') || ui.authEmail || '').trim();
  ui.authEmail = email;
  ui.onboardNotice = '';
  signInWithPassword(email, ui.authPassword)
    .then(() => {
      ui.authPassword = '';
      toast('Signed in');
      render();
    })
    .catch((err) => {
      ui.onboardNotice = err.message || 'That email or password is not right.';
      toast(ui.onboardNotice);
      render();
    });
}

function onKey(event) {
  if (event.key === 'Escape') dismissSheet();
  if (
    event.key === 'Enter' &&
    !event.shiftKey &&
    ui.sheet?.type === 'ai-chat' &&
    event.target?.dataset?.act === 'ai-draft'
  ) {
    event.preventDefault();
    submitAiChat();
  }
}

function keyboardOverlap() {
  const vv = window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
}

function syncKeyboardInset() {
  document.documentElement.style.setProperty('--keyboard-inset', `${keyboardOverlap()}px`);
}

function revealSheetField(el) {
  const sheet = el.closest('.sheet');
  if (!sheet) return;
  const pad = 12;
  const bounds = sheet.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  if (rect.bottom > bounds.bottom - pad) sheet.scrollTop += rect.bottom - (bounds.bottom - pad);
  else if (rect.top < bounds.top + pad) sheet.scrollTop -= bounds.top + pad - rect.top;
}

function onFocusIn(event) {
  const el = event.target;
  if (!(el instanceof HTMLElement) || !el.matches('input, textarea, select')) return;
  if (!el.closest('.sheet')) return;
  const y = window.scrollY;
  const fix = () => {
    if (window.scrollY !== y) window.scrollTo(0, y);
    syncKeyboardInset();
    revealSheetField(el);
  };
  fix();
  window.setTimeout(fix, 50);
  window.setTimeout(fix, 320);
}

function sheetFieldFrom(node) {
  if (!(node instanceof Element)) return null;
  const label = node.closest('label');
  const control =
    node.closest('input, textarea, select') ||
    label?.control ||
    (label?.htmlFor ? document.getElementById(label.htmlFor) : null) ||
    label?.querySelector('input, textarea, select');
  if (!(control instanceof HTMLElement) || !control.closest('.sheet')) return null;
  if (control.matches(':disabled') || control.readOnly) return null;
  return control;
}

let sheetTouch = null;
let touchInsideSheet = false;
let pendingSheetControl = null;
let sheetTouchTimer = 0;

function clearSheetTouch() {
  touchInsideSheet = false;
  pendingSheetControl = null;
  clearTimeout(sheetTouchTimer);
}

function armSheetTouch(inside, control) {
  touchInsideSheet = inside;
  pendingSheetControl = control || null;
  clearTimeout(sheetTouchTimer);
  sheetTouchTimer = setTimeout(clearSheetTouch, 800);
}

function sheetControlFrom(node) {
  if (!(node instanceof Element)) return null;
  const boundary = node.closest('[data-stop]');
  let el = node;
  while (el) {
    if (el.dataset?.act && el.matches('button, a')) return el;
    if (boundary && el === boundary) return null;
    el = el.parentElement;
  }
  return null;
}

function onSheetTouchStart(event) {
  clearSheetTouch();
  if (event.touches.length !== 1) {
    sheetTouch = null;
    return;
  }
  const touch = event.touches[0];
  sheetTouch = { x: touch.clientX, y: touch.clientY };
}

function onSheetTouchEnd(event) {
  const start = sheetTouch;
  sheetTouch = null;
  if (!start || event.changedTouches.length !== 1) return;
  const touch = event.changedTouches[0];
  if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 12) return;

  const target = event.target instanceof Element ? event.target : event.target?.parentElement || null;
  const inside = Boolean(target?.closest?.('[data-stop]'));
  const field = sheetFieldFrom(event.target);
  if (field) {
    // Stop the delayed click from landing on the backdrop after the keyboard
    // shifts the sheet, and focus the field in this gesture so iOS opens the keyboard.
    event.preventDefault();
    armSheetTouch(true, null);
    if (document.activeElement !== field) {
      try {
        field.focus({ preventScroll: true });
      } catch {
        field.focus();
      }
    }
    return;
  }

  if (inside) {
    armSheetTouch(true, sheetControlFrom(target));
    return;
  }

  const overlay = target?.closest?.('.overlay');
  if (!overlay || ui.sheet?.busy) return;
  // WebKit does not synthesize a click for the dimmed backdrop, so the click
  // handler never sees the tap. preventDefault stops a later click from landing
  // on whatever was underneath after the sheet closes.
  event.preventDefault();
  clearSheetTouch();
  dismissSheet();
}

let edgeSwipe = null;
let daySwipe = null;
let swallowClick = false;

function daySwipeEnabled() {
  if (ui.screen !== 'app' || ui.sheet) return false;
  if (ui.tab === 'diary') return true;
  return ui.tab === 'workouts' && ui.workoutView === 'home';
}

function onDayPointerDown(event) {
  daySwipe = null;
  if (!daySwipeEnabled() || event.isPrimary === false) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.clientX <= 28) return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest('[data-date-swipe]')) return;
  if (target.closest('input, textarea, select, [data-wheel], .overlay')) return;
  daySwipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
}

function onDayPointerUp(event) {
  if (!daySwipe || event.pointerId !== daySwipe.id) return;
  const dx = event.clientX - daySwipe.x;
  const dy = event.clientY - daySwipe.y;
  daySwipe = null;
  if (!daySwipeEnabled()) return;
  const delta = dateSwipeDelta(dx, dy);
  if (!delta) return;
  swallowClick = true;
  window.setTimeout(() => {
    swallowClick = false;
  }, 500);
  ui.date = addDays(ui.date, delta);
  render();
}

function onDayPointerCancel(event) {
  if (daySwipe && event.pointerId === daySwipe.id) daySwipe = null;
}

function onEdgePointerDown(event) {
  if (event.pointerType === 'mouse' || event.isPrimary === false || event.clientX > 28) {
    edgeSwipe = null;
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('[data-wheel], input, textarea, select')) {
    edgeSwipe = null;
    return;
  }
  edgeSwipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
}

function onEdgePointerUp(event) {
  if (!edgeSwipe || event.pointerId !== edgeSwipe.id) return;
  const dx = event.clientX - edgeSwipe.x;
  const dy = event.clientY - edgeSwipe.y;
  edgeSwipe = null;
  if (dx < 72 || Math.abs(dy) > 56) return;
  swallowClick = true;
  window.setTimeout(() => {
    swallowClick = false;
  }, 500);
  stepBack();
}

function onEdgePointerCancel(event) {
  if (edgeSwipe && event.pointerId === edgeSwipe.id) edgeSwipe = null;
}

function listenForHardwareBack() {
  const pending = App.addListener('backButton', () => {
    if (stepBack()) return;
    Promise.resolve(App.exitApp()).catch(() => {});
  });
  if (pending && typeof pending.catch === 'function') pending.catch(() => {});
}

export function init() {
  lockNativeViewport();
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKey);
  document.addEventListener('touchstart', onSheetTouchStart, { passive: true });
  document.addEventListener('touchend', onSheetTouchEnd, { passive: false });
  document.addEventListener('focusin', onFocusIn);
  window.visualViewport?.addEventListener('resize', syncKeyboardInset);
  window.visualViewport?.addEventListener('scroll', syncKeyboardInset);
  window.addEventListener('resize', () => {
    syncKeyboardInset();
    applySafeTop();
    syncHeaderOffset();
  });
  document.addEventListener('pointerdown', onEdgePointerDown);
  document.addEventListener('pointerup', onEdgePointerUp);
  document.addEventListener('pointercancel', onEdgePointerCancel);
  document.addEventListener('pointerdown', onDayPointerDown);
  document.addEventListener('pointerup', onDayPointerUp);
  document.addEventListener('pointercancel', onDayPointerCancel);
  if (!isNativeApp() && isPrivacyPath(window.location.pathname)) ui.screen = 'privacy';
  applySafeTop();
  listenForHardwareBack();
  window.addEventListener('popstate', () => {
    ui.privacyFromApp = false;
    ui.screen = !isNativeApp() && isPrivacyPath(window.location.pathname) ? 'privacy' : 'app';
    ui.sheet = null;
    render();
  });
  initNativeShell();
  render();
  document.fonts?.ready?.then(() => syncHeaderOffset()).catch(() => {});
  initCloud({
    getState: () => state,
    setState(next) {
      state = next;
      saveState(state);
    },
    onSignedIn() {
      ui.primerQueued = true;
    },
    onChange: render,
  });
  initHealth({ onChange: render });
  initDaySurface({ getState: () => state, onChange: render });
}
