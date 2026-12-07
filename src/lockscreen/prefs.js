import { emptyDayPrefs, normalizeDayPrefs } from './model.js';

export const DAY_SURFACE_KEY = 'pepstep:day-surface';

function defaultStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* localStorage is unavailable while the page is blocked. */
  }
  return null;
}

export function readDayPrefs(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem?.(DAY_SURFACE_KEY);
    if (!raw) return emptyDayPrefs();
    return normalizeDayPrefs(JSON.parse(raw));
  } catch {
    return emptyDayPrefs();
  }
}

export function writeDayPrefs(prefs, storage = defaultStorage()) {
  const next = normalizeDayPrefs(prefs);
  try {
    storage?.setItem?.(DAY_SURFACE_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota and private-mode failures */
  }
  return next;
}

export function clearDayPrefs(storage = defaultStorage()) {
  try {
    storage?.removeItem?.(DAY_SURFACE_KEY);
  } catch {
    /* ignore */
  }
}
