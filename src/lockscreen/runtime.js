import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from '../native/platform.js';
import { todayISO } from '../utils.js';
import { daySnapshot, msUntilLocalMidnight, surfaceAction, surfacePayload } from './model.js';
import { clearDayPrefs, readDayPrefs } from './prefs.js';

const PepStepLiveActivity = registerPlugin('PepStepLiveActivity', {
  web: () => import('./liveActivity.web.js'),
});

let hooks = {
  getState: () => ({}),
  onChange: () => {},
};
let osStatus = 'unknown';
let runningDay = '';
let midnightTimer = 0;
let syncTimer = 0;

export function currentOsStatus() {
  return osStatus;
}

export function noteOsStatus(status) {
  osStatus = status || 'unknown';
}

async function nativeCall(method, payload) {
  if (!isNativeApp()) return { supported: false, running: false, day: '' };
  try {
    return (await PepStepLiveActivity[method](payload)) || { supported: false };
  } catch {
    return { supported: false, running: false, day: '' };
  }
}

export async function requestNotificationPermission() {
  if (!isNativeApp()) return 'web';
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const result = await LocalNotifications.requestPermissions();
    return result?.display || 'denied';
  } catch {
    return 'denied';
  }
}

export async function checkNotificationPermission() {
  if (!isNativeApp()) return 'web';
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const result = await LocalNotifications.checkPermissions();
    return result?.display || 'prompt';
  } catch {
    return 'prompt';
  }
}

function armMidnight(now = new Date()) {
  clearTimeout(midnightTimer);
  const wait = msUntilLocalMidnight(now);
  midnightTimer = setTimeout(() => {
    runningDay = '';
    void nativeCall('end');
  }, wait + 250);
}

export async function stopDaySurface() {
  runningDay = '';
  clearTimeout(midnightTimer);
  await nativeCall('end');
}

export async function resetDaySurface() {
  clearDayPrefs();
  await stopDaySurface();
}

export async function syncDaySurface({ forceStart = false, now = new Date() } = {}) {
  const prefs = readDayPrefs();
  const today = todayISO();
  const snapshot = daySnapshot(hooks.getState() || {}, today);
  if (!prefs.enabled) {
    if (runningDay) await stopDaySurface();
    return;
  }
  if (isNativeApp() && osStatus !== 'granted') {
    if (runningDay) await stopDaySurface();
    return;
  }
  const status = await nativeCall('status');
  const nativeDay = status?.day || '';
  const dayChanged = Boolean((runningDay && runningDay !== today) || (nativeDay && nativeDay !== today));
  const running = !dayChanged && (runningDay === today || (status?.running && nativeDay === today));
  const action = surfaceAction({
    enabled: true,
    hasLog: snapshot.hasLog,
    running,
    forceStart,
    dayChanged,
  });
  if (action === 'idle') return;
  if (action === 'end') {
    await stopDaySurface();
    return;
  }
  if (action === 'restart') await stopDaySurface();
  const payload = surfacePayload(snapshot, now);
  const method = action === 'sync' && running ? 'update' : 'start';
  const result = await nativeCall(method, payload);
  if (result?.activitiesEnabled === false) return;
  runningDay = today;
  armMidnight(now);
}

export function queueDaySurface() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    void syncDaySurface();
  }, 280);
}

function onVisible() {
  if (document.visibilityState !== 'visible') return;
  void syncDaySurface();
}

export function initDaySurface(next = {}) {
  hooks = { ...hooks, ...next };
  document.addEventListener('visibilitychange', onVisible);
  if (!isNativeApp()) {
    noteOsStatus('web');
    void syncDaySurface();
    return;
  }
  checkNotificationPermission()
    .then((status) => {
      noteOsStatus(status);
      hooks.onChange?.();
      return syncDaySurface();
    })
    .catch(() => {});
}
