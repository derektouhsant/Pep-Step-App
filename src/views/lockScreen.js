import { esc, formatFullDate, todayISO } from '../utils.js';
import { LOCK_MOTTO, PRIMER_BODY, daySnapshot, ringGeometry } from '../lockscreen/model.js';

export function daySurfaceStatus({ prefs, native, platform, osStatus }) {
  if (!native) {
    return 'In the browser this is a preview. On iPhone it stays on the lock screen, and on Android it is a quiet notification.';
  }
  if (prefs?.choice === 'denied' || osStatus === 'denied') {
    return 'Notifications are off. Turn them on in Settings, then turn this on.';
  }
  if (prefs?.enabled) {
    return platform === 'android'
      ? 'On. A quiet notification shows calories left until midnight.'
      : "On. Today's ring stays on the lock screen until midnight.";
  }
  return 'Off. Turn this on to see calories left on the lock screen.';
}

export function renderPrimer() {
  return `
    <div class="overlay" data-notify-primer>
      <div class="sheet notify-primer" data-stop role="dialog" aria-labelledby="notify-primer-title">
        <div class="grab"></div>
        <p class="tiny">PepStep</p>
        <h2 id="notify-primer-title">See your day</h2>
        <p>${PRIMER_BODY}.</p>
        <p class="motto">${LOCK_MOTTO}</p>
        <button type="button" class="primary-btn" data-act="notify-allow">Turn on</button>
        <button type="button" class="text-btn" style="width:100%;margin-top:8px" data-act="notify-later">Not now</button>
      </div>
    </div>
  `;
}

function lockClock(now) {
  const hour = now.getHours() % 12 || 12;
  const minute = String(now.getMinutes()).padStart(2, '0');
  return `${hour}:${minute}`;
}

function ringMarkup(snapshot) {
  const { circ, offset } = ringGeometry(snapshot.progress);
  const center = formatAbs(snapshot.caloriesLeft);
  const sub = snapshot.over ? 'over' : 'cal left';
  return `
    <div class="ring-wrap lock-ring">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="ring-bg" cx="60" cy="60" r="52"></circle>
        <circle class="ring-fg" cx="60" cy="60" r="52" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
      </svg>
      <div class="ring-center">
        <div class="ring-num">${esc(center)}</div>
        <div class="ring-sub">${esc(sub)}</div>
      </div>
    </div>
  `;
}

function formatAbs(value) {
  return Math.abs(Math.round(Number(value) || 0)).toLocaleString('en-US');
}

function workoutMarkup(line) {
  const text = line || 'Workout · not logged';
  const parts = text.split('✓');
  if (parts.length === 1) return esc(text);
  return `${esc(parts[0])}<span class="lock-check">✓</span>${esc(parts.slice(1).join('✓'))}`;
}

export function renderLockScreenMock(snapshot, now = new Date()) {
  const day = snapshot?.day || todayISO();
  return `
    <div class="lock-phone" data-lock-preview>
      <div class="lock-time">${esc(lockClock(now))}</div>
      <div class="lock-date">${esc(formatFullDate(day))}</div>
      <article class="lock-card">
        <div class="lock-card-top">
          <span class="tiny">PepStep</span>
          <span class="lock-motto">${LOCK_MOTTO}</span>
        </div>
        <div class="lock-card-body">
          ${ringMarkup(snapshot || { progress: 0, caloriesLeft: 0, over: false })}
          <div class="lock-copy">
            <p class="lock-left">${esc(snapshot?.calorieLine || '0 cal left')}</p>
            <p class="lock-macros">${esc(snapshot?.macroLine || 'P 0g · C 0g · F 0g left')}</p>
            <p class="lock-workout">${workoutMarkup(snapshot?.workoutLine)}</p>
          </div>
        </div>
      </article>
    </div>
  `;
}

export function renderDaySurfaceCard(state, extras = {}) {
  const native = Boolean(extras.native);
  const platform = extras.platform || (native ? 'ios' : 'web');
  const provided = extras.daySurface;
  const prefs = provided?.prefs || { asked: false, enabled: false, choice: '' };
  const snapshot = provided?.snapshot || daySnapshot(state, extras.today || todayISO());
  const osStatus = provided?.osStatus || extras.osStatus || (native ? 'unknown' : 'web');
  const on = Boolean(prefs.enabled);
  const mock = native ? '' : renderLockScreenMock(snapshot, provided?.now || extras.now);
  return `
    <section class="card" data-day-surface>
      <div class="tiny">Lock screen</div>
      <div class="row" style="margin:8px 0 10px">
        <strong>Calories left</strong>
        <button type="button" class="health-switch ${on ? 'on' : ''}" data-act="toggle-day-surface" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="Lock screen ${on ? 'on' : 'off'}">
          <span></span>
        </button>
      </div>
      <p class="disclaimer">${esc(daySurfaceStatus({ prefs, native, platform, osStatus }))}</p>
      <p class="muted">${LOCK_MOTTO}</p>
      ${mock}
    </section>
  `;
}
