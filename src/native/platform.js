import { Capacitor } from '@capacitor/core';
import { safeTopPx } from './safeTop.js';

export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

export function isNativeIos() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export function isNativeAndroid() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isNativeHealth() {
  return isNativeIos() || isNativeAndroid();
}

export function lockNativeViewport() {
  if (!isNativeApp()) return;
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  const content = meta.getAttribute('content') || '';
  if (/\bmaximum-scale\s*=/.test(content)) return;
  meta.setAttribute('content', `${content.trim()}, maximum-scale=1`);
}

export function standaloneIos() {
  if (typeof navigator === 'undefined' || isNativeApp()) return false;
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (!ios) return false;
  const displayMode = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return navigator.standalone === true || displayMode;
}

function measureSafeAreaTop() {
  const probe = document.createElement('div');
  probe.style.boxSizing = 'content-box';
  probe.style.position = 'fixed';
  probe.style.left = '0';
  probe.style.top = '0';
  probe.style.width = '0';
  probe.style.border = '0';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.height = 'constant(safe-area-inset-top)';
  probe.style.height = 'env(safe-area-inset-top)';
  document.documentElement.appendChild(probe);
  const top = probe.getBoundingClientRect().height;
  probe.remove();
  return top;
}

/** Pad the header when iOS draws the status bar over the web view and env() is 0. */
export function applySafeTop() {
  if (typeof document === 'undefined') return;
  const top = safeTopPx({
    measured: measureSafeAreaTop(),
    nativeIos: isNativeIos(),
    standaloneIos: standaloneIos(),
  });
  if (top > 0) document.documentElement.style.setProperty('--safe-top', `${top}px`);
  else document.documentElement.style.removeProperty('--safe-top');
}

export async function initNativeShell() {
  lockNativeViewport();
  if (!isNativeApp()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#0A2540' });
  } catch {
    /* Status bar is unavailable outside the native shell. */
  }
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch {
    /* Splash screen plugin hides itself after launch. */
  }
}
