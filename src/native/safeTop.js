// iPhone status-bar / Dynamic Island inset when the web view reports none.
// 59px clears a Dynamic Island; a real env() value is used instead when present.
export const IOS_SAFE_TOP_FALLBACK = 59;

export function safeTopPx({ measured = 0, nativeIos = false, standaloneIos = false } = {}) {
  const value = Number(measured);
  if (Number.isFinite(value) && value > 0) return Math.round(value);
  if (nativeIos || standaloneIos) return IOS_SAFE_TOP_FALLBACK;
  return 0;
}
