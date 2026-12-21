import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  customExerciseToRow,
  isMissingCustomExercisesTable,
  rowToCustomExercise,
} from '../customItems.js';
import { normalizeOnboarding } from '../onboarding.js';
import { defaultState } from '../storage.js';
import { normalizeMicroPrefs } from '../micros.js';
import { explicitWorkoutDay, isMissingWorkoutDayColumn, workoutDay } from '../workoutDay.js';
import { DELETE_ACCOUNT_NOT_INSTALLED, isDeleteAccountMissing } from './deleteAccountError.js';
import { friendlyAuthError, validEmail } from './passwordRules.js';
import { loadProfile, saveProfile } from './profile.js';
import { getSupabase, isCloudConfigured } from './supabase.js';
import { isMissingAiLogTable } from '../ai/aiLog.js';
import { mergeStates } from './merge.js';

export const NATIVE_AUTH_REDIRECT = 'pepstep://auth/callback';

const A2HS_KEY = 'pepstep:a2hs-dismissed';

const syncInfo = {
  configured: isCloudConfigured(),
  user: null,
  status: isCloudConfigured() ? 'offline' : 'unconfigured',
  lastSyncedAt: null,
  error: '',
  a2hsDismissed: false,
  customExercisesRemote: null,
  workoutDayRemote: null,
  authReady: !isCloudConfigured(),
  passwordRecovery: false,
};

let hooks = {
  getState: () => defaultState(),
  setState: () => {},
  onChange: () => {},
};

let pushTimer = 0;
let pushChain = Promise.resolve();
let hydrateChain = Promise.resolve();
let started = false;
let syncEpoch = 0;

function invalidateSync() {
  syncEpoch += 1;
  clearTimeout(pushTimer);
}

function clearSupabaseAuthStorage() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.includes('auth')) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function getSyncInfo() {
  return syncInfo;
}

export function isStandaloneApp() {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return true;
  return (
    window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches
  );
}

export function loadA2hsDismissed() {
  try {
    syncInfo.a2hsDismissed = localStorage.getItem(A2HS_KEY) === '1';
  } catch {
    syncInfo.a2hsDismissed = false;
  }
  return syncInfo.a2hsDismissed;
}

export function dismissA2hs() {
  syncInfo.a2hsDismissed = true;
  try {
    localStorage.setItem(A2HS_KEY, '1');
  } catch {
    /* ignore */
  }
}

function paintSyncUi() {
  const label =
    !syncInfo.configured
      ? 'Not configured'
      : !syncInfo.user
        ? 'Offline on this device'
        : syncInfo.status === 'syncing' || syncInfo.status === 'pending'
          ? 'Syncing…'
          : syncInfo.status === 'error'
            ? 'Sync error'
            : syncInfo.status === 'synced'
              ? 'Synced'
              : 'Signed in';
  const tone =
    syncInfo.status === 'error' ? 'err' : syncInfo.status === 'synced' ? 'ok' : syncInfo.user ? 'pending' : 'off';
  for (const el of document.querySelectorAll('[data-sync-pill]')) {
    el.textContent = label;
    el.classList.remove('err', 'ok', 'pending', 'off');
    el.classList.add(tone);
  }
}

function setStatus(status, error = '') {
  syncInfo.status = status;
  syncInfo.error = error || '';
  paintSyncUi();
}

function toMillis(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : null;
}

function toIso(ms) {
  if (!ms) return null;
  return new Date(ms).toISOString();
}

function throwIfError(error, fallback) {
  if (error) throw new Error(error.message || fallback);
}

function noteCustomExerciseTable(error) {
  if (!isMissingCustomExercisesTable(error)) return false;
  syncInfo.customExercisesRemote = false;
  return true;
}

const SESSION_COLUMNS = 'id,name,plan_id,started_at,finished_at,exercises';

function sessionRow(userId, workout, now, { finished = true } = {}) {
  const row = {
    id: workout.id,
    user_id: userId,
    name: workout.name || 'Workout',
    plan_id: workout.planId || null,
    started_at: toIso(workout.startedAt),
    finished_at: finished ? toIso(workout.finishedAt) : null,
    exercises: workout.exercises || [],
    updated_at: now,
  };
  if (syncInfo.workoutDayRemote !== false) {
    const day = workoutDay(workout);
    if (day) row.day = day;
  }
  return row;
}

async function loadWorkoutSessions(supabase, userId) {
  const withDay = await supabase
    .from('workout_sessions')
    .select(`${SESSION_COLUMNS},day`)
    .eq('user_id', userId);
  if (!isMissingWorkoutDayColumn(withDay.error)) {
    if (!withDay.error) syncInfo.workoutDayRemote = true;
    return withDay;
  }
  syncInfo.workoutDayRemote = false;
  return supabase.from('workout_sessions').select(SESSION_COLUMNS).eq('user_id', userId);
}

async function upsertWorkoutSessions(supabase, rows) {
  if (!rows.length) return;
  const { error } = await supabase.from('workout_sessions').upsert(rows, { onConflict: 'user_id,id' });
  if (!isMissingWorkoutDayColumn(error)) {
    if (!error && rows.some((row) => row.day)) syncInfo.workoutDayRemote = true;
    throwIfError(error, 'Could not save workouts');
    return;
  }
  syncInfo.workoutDayRemote = false;
  const slim = rows.map(({ day, ...rest }) => rest);
  const retry = await supabase.from('workout_sessions').upsert(slim, { onConflict: 'user_id,id' });
  throwIfError(retry.error, 'Could not save workouts');
}

export async function cloudStateFromTables(supabase, userId) {
  const [profile, daysRes, foodsRes, exercisesRes, sessionsRes, plansRes] = await Promise.all([
    loadProfile(supabase, userId),
    supabase.from('diary_days').select('day,water,meals').eq('user_id', userId),
    supabase.from('custom_foods').select('id,name,serving,calories,carbs,protein,fat').eq('user_id', userId),
    supabase.from('custom_exercises').select('id,name,body_part,log').eq('user_id', userId),
    loadWorkoutSessions(supabase, userId),
    supabase.from('workout_plans').select('id,name,source,exercises,created_at').eq('user_id', userId),
  ]);

  throwIfError(daysRes.error, 'Could not load diary');
  throwIfError(foodsRes.error, 'Could not load custom foods');
  const customExercisesMissing = noteCustomExerciseTable(exercisesRes.error);
  if (!customExercisesMissing) {
    throwIfError(exercisesRes.error, 'Could not load custom exercises');
    syncInfo.customExercisesRemote = true;
  }
  throwIfError(sessionsRes.error, 'Could not load workouts');
  throwIfError(plansRes.error, 'Could not load plans');

  const diary = {};
  for (const row of daysRes.data || []) {
    const key = String(row.day).slice(0, 10);
    diary[key] = {
      water: Number(row.water) || 0,
      meals: row.meals || {},
    };
  }

  const sessions = sessionsRes.data || [];
  const workoutHistory = sessions
    .filter((row) => row.finished_at)
    .map((row) => ({
      id: row.id,
      name: row.name,
      planId: row.plan_id || undefined,
      startedAt: toMillis(row.started_at),
      finishedAt: toMillis(row.finished_at),
      day: explicitWorkoutDay(row.day) || undefined,
      exercises: row.exercises || [],
    }))
    .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0))
    .slice(0, 50);

  const activeRow = sessions
    .filter((row) => !row.finished_at)
    .sort((a, b) => toMillis(b.started_at) - toMillis(a.started_at))[0];

  const cloud = defaultState();
  const rawGoals = { ...(profile?.goals || {}) };
  cloud.microPrefs = normalizeMicroPrefs(rawGoals.microPrefs);
  delete rawGoals.microPrefs;
  cloud.goals = { ...cloud.goals, ...rawGoals };
  cloud.lastSets = profile?.last_sets || {};
  cloud.onboarding = normalizeOnboarding(profile?.onboarding);
  cloud.diary = diary;
  cloud.customFoods = (foodsRes.data || []).map((row) => ({
    id: row.id,
    name: row.name,
    serving: row.serving,
    calories: Number(row.calories) || 0,
    carbs: Number(row.carbs) || 0,
    protein: Number(row.protein) || 0,
    fat: Number(row.fat) || 0,
    custom: true,
  }));
  cloud.customExercises = customExercisesMissing
    ? []
    : (exercisesRes.data || []).map((row) => rowToCustomExercise(row)).filter(Boolean);
  cloud.workoutHistory = workoutHistory;
  cloud.activeWorkout = activeRow
    ? {
        id: activeRow.id,
        name: activeRow.name,
        planId: activeRow.plan_id || undefined,
        startedAt: toMillis(activeRow.started_at),
        day: explicitWorkoutDay(activeRow.day) || undefined,
        exercises: activeRow.exercises || [],
      }
    : null;
  cloud.plans = (plansRes.data || []).map((row) => ({
    id: row.id,
    name: row.name,
    source: row.source || 'diy',
    exercises: row.exercises || [],
    createdAt: toMillis(row.created_at) || Date.now(),
  }));
  return cloud;
}

async function deleteMissing(supabase, table, userId, localIds) {
  const { data, error } = await supabase.from(table).select('id').eq('user_id', userId);
  throwIfError(error, `Could not list ${table}`);
  const extra = (data || []).map((row) => row.id).filter((id) => !localIds.has(id));
  if (!extra.length) return;
  const { error: delError } = await supabase.from(table).delete().eq('user_id', userId).in('id', extra);
  throwIfError(delError, `Could not prune ${table}`);
}

export async function pushStateToCloud(supabase, userId, state) {
  const now = new Date().toISOString();

  await saveProfile(supabase, userId, state, now);

  const days = Object.entries(state.diary || {}).map(([day, data]) => ({
    user_id: userId,
    day,
    water: Number(data?.water) || 0,
    meals: data?.meals || {},
    updated_at: now,
  }));
  if (days.length) {
    const { error } = await supabase.from('diary_days').upsert(days, { onConflict: 'user_id,day' });
    throwIfError(error, 'Could not save diary');
  }

  const foods = (state.customFoods || []).map((food) => ({
    id: food.id,
    user_id: userId,
    name: food.name,
    serving: food.serving || '1 serving',
    calories: Number(food.calories) || 0,
    carbs: Number(food.carbs) || 0,
    protein: Number(food.protein) || 0,
    fat: Number(food.fat) || 0,
    updated_at: now,
  }));
  if (foods.length) {
    const { error } = await supabase.from('custom_foods').upsert(foods, { onConflict: 'user_id,id' });
    throwIfError(error, 'Could not save custom foods');
  }
  await deleteMissing(supabase, 'custom_foods', userId, new Set((state.customFoods || []).map((f) => f.id)));

  const exerciseRows = (state.customExercises || [])
    .map((exercise) => customExerciseToRow(userId, exercise, now))
    .filter(Boolean);
  let exercisesReady = true;
  if (exerciseRows.length) {
    const { error } = await supabase.from('custom_exercises').upsert(exerciseRows, { onConflict: 'user_id,id' });
    if (noteCustomExerciseTable(error)) exercisesReady = false;
    else throwIfError(error, 'Could not save custom exercises');
  }
  if (exercisesReady) {
    const listedExercises = await supabase.from('custom_exercises').select('id').eq('user_id', userId);
    if (noteCustomExerciseTable(listedExercises.error)) exercisesReady = false;
    else {
      throwIfError(listedExercises.error, 'Could not list custom exercises');
      const exerciseIds = new Set(exerciseRows.map((row) => row.id));
      const extraExercises = (listedExercises.data || [])
        .map((row) => row.id)
        .filter((id) => !exerciseIds.has(id));
      if (extraExercises.length) {
        const { error } = await supabase
          .from('custom_exercises')
          .delete()
          .eq('user_id', userId)
          .in('id', extraExercises);
        throwIfError(error, 'Could not prune custom exercises');
      }
      syncInfo.customExercisesRemote = true;
    }
  }

  const historyRows = (state.workoutHistory || []).map((w) => sessionRow(userId, w, now));
  const active = state.activeWorkout;
  const sessionRows = [...historyRows];
  if (active?.id && !historyRows.some((row) => row.id === active.id)) {
    sessionRows.push(sessionRow(userId, active, now, { finished: false }));
  }
  await upsertWorkoutSessions(supabase, sessionRows);
  await deleteMissing(
    supabase,
    'workout_sessions',
    userId,
    new Set(sessionRows.map((row) => row.id))
  );

  const plans = (state.plans || []).map((plan) => ({
    id: plan.id,
    user_id: userId,
    name: plan.name || 'Plan',
    source: plan.source || 'diy',
    // DIY and AI plans store an exercise array. The 16-week program stores
    // its weeks, prescriptions, and cursor as a jsonb object ({ kind: 'program' }).
    exercises: plan.exercises || [],
    created_at: toIso(plan.createdAt) || now,
    updated_at: now,
  }));
  if (plans.length) {
    const { error } = await supabase.from('workout_plans').upsert(plans, { onConflict: 'user_id,id' });
    throwIfError(error, 'Could not save plans');
  }
  await deleteMissing(supabase, 'workout_plans', userId, new Set((state.plans || []).map((p) => p.id)));
}

export async function clearCloudData() {
  const supabase = getSupabase();
  const userId = syncInfo.user?.id;
  if (!supabase || !userId) return;
  const tables = ['diary_days', 'custom_foods', 'custom_exercises', 'workout_sessions', 'workout_plans', 'ai_log_events', 'profiles'];
  for (const table of tables) {
    const { error } = await supabase.from(table).delete().eq('user_id', userId);
    if (table === 'custom_exercises' && noteCustomExerciseTable(error)) continue;
    if (table === 'ai_log_events' && isMissingAiLogTable(error)) continue;
    throwIfError(error, `Could not clear ${table}`);
  }
}

function hydrateFromCloud() {
  hydrateChain = hydrateChain.then(runHydrate, runHydrate);
  return hydrateChain;
}

async function runHydrate() {
  const epoch = syncEpoch;
  const supabase = getSupabase();
  const user = syncInfo.user;
  if (!supabase || !user || epoch !== syncEpoch) return;

  setStatus('syncing');
  try {
    const cloud = await cloudStateFromTables(supabase, user.id);
    if (epoch !== syncEpoch) return;
    const local = hooks.getState();
    const localOwner = local.meta?.userId || null;
    let next;
    if (localOwner && localOwner !== user.id) {
      next = cloud;
    } else {
      next = mergeStates(local, cloud);
    }
    next.meta = { ...(next.meta || {}), userId: user.id, savedAt: Date.now() };
    if (epoch !== syncEpoch) return;
    hooks.setState(next, { sync: false });
    await pushStateToCloud(supabase, user.id, next);
    if (epoch !== syncEpoch) return;
    syncInfo.lastSyncedAt = Date.now();
    setStatus('synced');
    hooks.onChange();
  } catch (err) {
    if (epoch !== syncEpoch) return;
    setStatus('error', err.message || 'Sync failed');
    hooks.onChange();
  }
}

async function flushPush() {
  const epoch = syncEpoch;
  const supabase = getSupabase();
  const user = syncInfo.user;
  if (!supabase || !user || epoch !== syncEpoch) return;
  const snapshot = hooks.getState();
  snapshot.meta = { ...(snapshot.meta || {}), userId: user.id };
  setStatus('syncing');
  try {
    await pushStateToCloud(supabase, user.id, snapshot);
    if (epoch !== syncEpoch) return;
    syncInfo.lastSyncedAt = Date.now();
    setStatus('synced');
  } catch (err) {
    if (epoch !== syncEpoch) return;
    setStatus('error', err.message || 'Sync failed');
  }
}

export function schedulePush() {
  if (!syncInfo.user) return;
  if (syncInfo.status !== 'syncing') setStatus('pending');
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushChain = pushChain.then(flushPush, flushPush);
  }, 700);
}

export async function syncNow() {
  if (!syncInfo.user) return;
  clearTimeout(pushTimer);
  await hydrateFromCloud();
}

function authRedirectTo() {
  if (Capacitor.isNativePlatform()) return NATIVE_AUTH_REDIRECT;
  return window.location.origin;
}

const handledAuthCodes = new Set();

function parseAuthCallback(url) {
  if (!url || !url.startsWith('pepstep://')) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const hash = new URLSearchParams((parsed.hash || '').replace(/^#/, ''));
  return {
    code: parsed.searchParams.get('code') || hash.get('code'),
    accessToken: hash.get('access_token'),
    refreshToken: hash.get('refresh_token'),
    type: parsed.searchParams.get('type') || hash.get('type') || '',
    error:
      parsed.searchParams.get('error_description') ||
      hash.get('error_description') ||
      parsed.searchParams.get('error') ||
      hash.get('error') ||
      '',
  };
}

async function completeNativeAuth(url) {
  const parsed = parseAuthCallback(url);
  if (!parsed) return;
  const supabase = getSupabase();
  if (!supabase) return;
  if (parsed.error) {
    setStatus('error', parsed.error);
    hooks.onChange();
    return;
  }
  if (parsed.code) {
    if (handledAuthCodes.has(parsed.code)) return;
    handledAuthCodes.add(parsed.code);
    const { error } = await supabase.auth.exchangeCodeForSession(parsed.code);
    if (error) {
      handledAuthCodes.delete(parsed.code);
      setStatus('error', error.message || 'Could not finish sign-in');
      hooks.onChange();
      return;
    }
    if (parsed.type === 'recovery') syncInfo.passwordRecovery = true;
    hooks.onChange();
    return;
  }
  if (parsed.accessToken && parsed.refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: parsed.accessToken,
      refresh_token: parsed.refreshToken,
    });
    if (error) {
      setStatus('error', error.message || 'Could not finish sign-in');
      hooks.onChange();
      return;
    }
    if (parsed.type === 'recovery') syncInfo.passwordRecovery = true;
    hooks.onChange();
  }
}

function listenForNativeAuth() {
  if (!Capacitor.isNativePlatform()) return;
  App.addListener('appUrlOpen', ({ url }) => {
    completeNativeAuth(url).catch((err) => {
      setStatus('error', err.message || 'Could not finish sign-in');
      hooks.onChange();
    });
  });
  App.getLaunchUrl()
    .then((launch) => {
      if (launch?.url) return completeNativeAuth(launch.url);
    })
    .catch(() => {});
}

export async function sendMagicLink(email) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Cloud sync is not configured');
  const trimmed = String(email || '').trim().toLowerCase();
  if (!trimmed || !trimmed.includes('@')) throw new Error('Enter a valid email');
  const { error } = await supabase.auth.signInWithOtp({
    email: trimmed,
    options: {
      emailRedirectTo: authRedirectTo(),
      shouldCreateUser: true,
    },
  });
  if (error) throw new Error(friendlyAuthError(error));
}

function requireCloudEmail(email) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Cloud sync is not configured');
  const trimmed = validEmail(email);
  if (!trimmed) throw new Error('Enter a valid email');
  return { supabase, email: trimmed };
}

export async function signUpWithPassword(email, password) {
  const { supabase, email: trimmed } = requireCloudEmail(email);
  const { data, error } = await supabase.auth.signUp({
    email: trimmed,
    password,
    options: { emailRedirectTo: authRedirectTo() },
  });
  if (error) throw new Error(friendlyAuthError(error));
  return { needsConfirmation: !data?.session };
}

export async function signInWithPassword(email, password) {
  const { supabase, email: trimmed } = requireCloudEmail(email);
  const { error } = await supabase.auth.signInWithPassword({ email: trimmed, password });
  if (error) throw new Error(friendlyAuthError(error));
}

export async function sendPasswordReset(email) {
  const { supabase, email: trimmed } = requireCloudEmail(email);
  const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
    redirectTo: authRedirectTo(),
  });
  if (error) throw new Error(friendlyAuthError(error));
}

export async function updatePassword(password) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Cloud sync is not configured');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(friendlyAuthError(error));
  syncInfo.passwordRecovery = false;
}

export async function deleteOwnAccount() {
  const supabase = getSupabase();
  if (!supabase || !syncInfo.user) throw new Error('Sign in before deleting your account');
  invalidateSync();
  const { error } = await supabase.rpc('delete_own_account');
  if (!error) return;
  if (syncInfo.status === 'syncing' || syncInfo.status === 'pending') {
    syncInfo.status = syncInfo.lastSyncedAt ? 'synced' : 'offline';
  }
  if (isDeleteAccountMissing(error)) throw new Error(DELETE_ACCOUNT_NOT_INSTALLED);
  throw new Error(error.message || 'Could not delete account');
}

export async function signOut(options = {}) {
  const supabase = getSupabase();
  if (!supabase) return;
  const { error } = await supabase.auth.signOut(options.local ? { scope: 'local' } : undefined);
  if (error) {
    if (options.local) clearSupabaseAuthStorage();
    throw error;
  }
}

export async function endLocalSession() {
  try {
    await signOut({ local: true });
  } catch {
    clearSupabaseAuthStorage();
  }
  applySession(null);
}

function applySession(session) {
  syncInfo.user = session?.user || null;
  if (!syncInfo.configured) {
    syncInfo.status = 'unconfigured';
    return;
  }
  if (!syncInfo.user) {
    syncInfo.status = 'offline';
    syncInfo.error = '';
  }
}

export async function initCloud(options) {
  hooks = { ...hooks, ...options };
  loadA2hsDismissed();
  if (started) return;
  started = true;

  const supabase = getSupabase();
  if (!supabase) {
    syncInfo.status = 'unconfigured';
    syncInfo.authReady = true;
    hooks.onChange();
    return;
  }

  listenForNativeAuth();
  try {
    const search = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    if ((search.get('type') || hash.get('type')) === 'recovery') syncInfo.passwordRecovery = true;
  } catch {
    /* ignore */
  }

  const authReadyTimer = setTimeout(() => {
    if (syncInfo.authReady) return;
    syncInfo.authReady = true;
    hooks.onChange();
  }, 4000);

  supabase.auth.onAuthStateChange(async (event, session) => {
    clearTimeout(authReadyTimer);
    syncInfo.authReady = true;
    applySession(session);
    if (event === 'PASSWORD_RECOVERY') {
      syncInfo.passwordRecovery = true;
      hooks.onChange();
      return;
    }
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
      if (event === 'SIGNED_IN' && !syncInfo.passwordRecovery) hooks.onSignedIn?.();
      if (session?.user) await hydrateFromCloud();
      else hooks.onChange();
      return;
    }
    if (event === 'SIGNED_OUT') {
      applySession(null);
      hooks.onChange();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !syncInfo.user) return;
    const active = document.activeElement;
    if (active && /^(input|textarea|select)$/i.test(active.tagName)) return;
    hydrateFromCloud();
  });
}
