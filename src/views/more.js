import { FOOD_DATA_CREDIT } from '../data/foodSearch.js';
import { renderDaySurfaceCard } from './lockScreen.js';
import { isHealthConnect } from '../health/copy.js';
import { calorieSummary } from '../onboarding.js';
import { esc } from '../utils.js';

export function renderInstallTip({ compact = false } = {}) {
  const steps = `
    <ol class="install-steps">
      <li>Open PepStep in <strong>Safari</strong> on iPhone (not Chrome or an in-app browser).</li>
      <li>Tap the <strong>Share</strong> button.</li>
      <li>Scroll and tap <strong>Add to Home Screen</strong>, then Add.</li>
    </ol>
  `;
  if (compact) {
    return `
      <div class="install-banner" role="note">
        <div>
          <div class="tiny">iPhone</div>
          <p>Add PepStep to your Home Screen for a full-screen app.</p>
        </div>
        <button class="text-btn" data-act="dismiss-a2hs">Got it</button>
      </div>
    `;
  }
  return `
    <section class="card">
      <div class="tiny">Add to Home Screen</div>
      <p class="disclaimer">PepStep is a mobile web app. On iPhone it installs like a native app from Safari, with navy branding and Home Screen icon.</p>
      ${steps}
    </section>
  `;
}

function syncLabel(cloud) {
  if (!cloud.configured) return 'Not configured';
  if (!cloud.user) return 'Offline on this device';
  if (cloud.status === 'syncing' || cloud.status === 'pending') return 'Syncing…';
  if (cloud.status === 'error') return 'Sync error';
  if (cloud.status === 'synced') return 'Synced';
  return 'Signed in';
}

function syncTime(cloud) {
  if (!cloud.lastSyncedAt) return '';
  try {
    return `Last sync ${new Date(cloud.lastSyncedAt).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })}`;
  } catch {
    return '';
  }
}

function privacyLink(href) {
  return `<a class="privacy-inline" href="${esc(href)}" data-act="open-privacy">Privacy policy</a>`;
}

export function renderAccount(cloud, ui, privacyHref = '/privacy') {
  const status = syncLabel(cloud);
  const tone =
    cloud.status === 'error' ? 'err' : cloud.status === 'synced' ? 'ok' : cloud.user ? 'pending' : 'off';

  if (!cloud.configured) {
    return `
      <section class="card">
        <div class="tiny">Account</div>
        <div class="row" style="margin:8px 0 10px">
          <strong>Cloud sync</strong>
          <span class="sync-pill ${tone}" data-sync-pill>${esc(status)}</span>
        </div>
        <p class="disclaimer">Accounts are optional. Without <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, PepStep stays on this browser via localStorage.</p>
      </section>
    `;
  }

  if (cloud.user) {
    return `
      <section class="card">
        <div class="tiny">Account</div>
        <div class="row" style="margin:8px 0 10px">
          <strong>Signed in</strong>
          <span class="sync-pill ${tone}" data-sync-pill>${esc(status)}</span>
        </div>
        <p class="disclaimer">${esc(cloud.user.email || 'Signed in')}</p>
        <p class="muted">${esc(syncTime(cloud) || 'Backing up diary, goals, and workouts.')}</p>
        ${cloud.error ? `<p class="warn">${esc(cloud.error)}</p>` : ''}
        <button type="button" class="steel-btn" style="width:100%;margin-top:12px" data-act="sync-now">Sync now</button>
        <button type="button" class="text-btn" style="width:100%;margin-top:8px" data-act="sign-out">Sign out</button>
      </section>
    `;
  }

  return `
    <section class="card">
      <div class="tiny">Account</div>
      <div class="row" style="margin:8px 0 10px">
        <strong>Cloud backup</strong>
        <span class="sync-pill ${tone}" data-sync-pill>${esc(status)}</span>
      </div>
      ${ui.accountNotice ? `<p class="account-notice" data-account-notice>${esc(ui.accountNotice)}</p>` : ''}
      <p class="disclaimer">Sign in to sync diary and workouts across devices. Until then, this browser keeps an offline copy.</p>
      ${ui.accountNotice ? '' : ''}
      <form data-auth-form>
      <div class="field">
        <label for="auth-email">Email</label>
        <input id="auth-email" type="email" inputmode="email" autocomplete="email" data-keep="auth-email" data-act="auth-email" placeholder="you@email.com" value="${esc(ui.authEmail || '')}" />
      </div>
      <div class="field">
        <label for="more-password">Password</label>
        <div class="password-row">
          <input id="more-password" type="${ui.authShowPassword ? 'text' : 'password'}" autocomplete="current-password" data-keep="auth-password" data-act="auth-password" value="${esc(ui.authPassword || '')}" />
          <button type="button" class="text-btn" data-act="toggle-password" data-which="auth-password">${ui.authShowPassword ? 'Hide' : 'Show'}</button>
        </div>
      </div>
      <button class="primary-btn" type="submit">Sign in</button>
      </form>
      <button type="button" class="text-btn onboard-quiet" data-act="more-forgot">Forgot password?</button>
      <button type="button" class="text-btn onboard-quiet" data-act="more-email-link">Email me a link</button>
      ${ui.onboardNotice ? `<p class="warn" style="margin-top:12px">${esc(ui.onboardNotice)}</p>` : ''}
      ${cloud.error ? `<p class="warn" style="margin-top:12px">${esc(cloud.error)}</p>` : ''}
      <p class="disclaimer" style="margin-top:14px">${privacyLink(privacyHref)}</p>
    </section>
  `;
}

function renderTrainingSetup(state) {
  return `
    <section class="card" data-calorie-setup>
      <div class="tiny">Daily calorie goal</div>
      <p class="disclaimer">${esc(calorieSummary(state?.onboarding, state?.goals))}</p>
      <p class="disclaimer">Estimates only, not medical advice.</p>
      <button type="button" class="steel-btn" style="width:100%;margin-top:12px" data-act="edit-onboarding">Recalculate</button>
      <button type="button" class="text-btn" style="width:100%;margin-top:8px" data-act="rebuild-plan">Rebuild my plan</button>
    </section>
  `;
}

function renderDeleteAccount() {
  return `
    <section class="card" data-delete-account>
      <div class="tiny">Delete account</div>
      <p class="disclaimer">Permanently deletes your PepStep account and all synced diary, workout, and starter-answer data. This cannot be undone.</p>
      <button type="button" class="danger-btn" data-act="delete-account">Delete account</button>
    </section>
  `;
}

export function renderHealthCard(health) {
  if (!health?.supported) return '';
  const on = Boolean(health.enabled);
  const status = health.status === 'connecting' ? 'Connecting…' : health.status === 'error' ? 'Needs attention' : on ? 'Connected' : 'Off';
  if (isHealthConnect(health)) {
    return `
    <section class="card">
      <div class="tiny">Health Connect</div>
      <div class="row" style="margin:8px 0 10px">
        <strong>Read exercise and steps</strong>
        <button type="button" class="health-switch ${on ? 'on' : ''}" data-act="toggle-health" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="Health Connect ${on ? 'on' : 'off'}">
          <span></span>
        </button>
      </div>
      <p class="disclaimer">${esc(status)}. PepStep can read steps and walking, running, and treadmill sessions. Nothing is written to Health Connect. Imported sessions stay on this phone and are not copied to your account.</p>
      <p class="muted">Turning this off hides Health Connect data in PepStep. To stop sharing, open Health Connect → App permissions → PepStep. If Health Connect is not installed, install it from the Play Store and try again.</p>
      ${health.error ? `<p class="warn" data-health-error>${esc(health.error)}</p>` : ''}
      ${
        on &&
        health.status !== 'connecting' &&
        health.fetchedAt &&
        !(health.stepsToday > 0) &&
        !(health.workouts || []).length
          ? `<p class="muted">If this stays empty, allow PepStep to read steps and exercise in Health Connect. Older sessions also need access to past data.</p>`
          : ''
      }
    </section>
  `;
  }
  return `
    <section class="card">
      <div class="tiny">Apple Health</div>
      <div class="row" style="margin:8px 0 10px">
        <strong>Read workouts and steps</strong>
        <button type="button" class="health-switch ${on ? 'on' : ''}" data-act="toggle-health" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="Apple Health ${on ? 'on' : 'off'}">
          <span></span>
        </button>
      </div>
      <p class="disclaimer">${esc(status)}. PepStep can read steps, heart rate, active energy, and walking, running, and treadmill workouts. Nothing is written to Apple Health. Imported workouts stay on this iPhone and are not copied to your account.</p>
      <p class="muted">Turning this off hides Apple Health data in PepStep. To stop sharing with the Health app, open Health → Sharing → Apps → PepStep.</p>
      ${health.error ? `<p class="warn" data-health-error>${esc(health.error)}</p>` : ''}
      ${
        on &&
        health.status !== 'connecting' &&
        health.fetchedAt &&
        !(health.stepsToday > 0) &&
        !(health.workouts || []).length
          ? `<p class="muted">If this stays empty, allow PepStep to read steps, workouts, heart rate, and active energy in the Health app.</p>`
          : ''
      }
    </section>
  `;
}

function onDeviceCopy(native, platform, cloud) {
  if (platform === 'android') {
    return cloud.user
      ? 'Signed-in diary, goals, workouts, and plans are stored on this phone and backed up to your PepStep account. Health Connect imports stay on this phone only. Clearing data removes the PepStep copy here and in the cloud. It does not delete anything in Health Connect.'
      : 'Diary, goals, workouts, and plans are stored on this phone until you sign in. Health Connect imports stay on this phone only and are not part of that copy.';
  }
  if (native) {
    return cloud.user
      ? 'Signed-in diary, goals, workouts, and plans are stored on this iPhone and backed up to your PepStep account. Apple Health imports stay on this iPhone only. Clearing data removes the PepStep copy here and in the cloud. It does not delete anything in Apple Health.'
      : 'Diary, goals, workouts, and plans are stored on this iPhone until you sign in. Apple Health imports stay on this iPhone only and are not part of that copy.';
  }
  return cloud.user
    ? 'Signed-in data is stored in this browser and backed up to your PepStep account. Clearing data removes it here and in the cloud.'
    : 'Diary, goals, workouts, and plans are stored in this browser with localStorage until you sign in. Clearing site data will erase the offline copy.';
}

export function renderMore(state, ui, cloud, extras = {}) {
  const native = Boolean(extras.native);
  const platform = extras.platform || (native ? 'ios' : 'web');
  const href = extras.privacyHref || '/privacy';
  return `
    <section class="card more-hero">
      <div class="tiny">PepStep Guide &amp; Research</div>
      <h1>PepStep</h1>
      <p style="margin:0;font-weight:800;color:var(--navy)">Put a Pep in Your Step</p>
      <p class="motto">Longevity is Movement</p>
      <p class="muted">Family owned · Veteran owned</p>
    </section>

    ${renderAccount(cloud, ui, href)}
    ${renderTrainingSetup(state)}
    ${cloud.user ? renderDeleteAccount() : ''}
    ${renderHealthCard(extras.health)}
    ${renderDaySurfaceCard(state, extras)}
    ${native ? '' : renderInstallTip()}

    <section class="card">
      <div class="tiny">This app</div>
      <p class="disclaimer">PepStep is <strong>Home, Diary, Workouts, and More</strong> — a log for longevity, movement, and function.</p>
    </section>

    <section class="card">
      <div class="tiny">Links</div>
      <a class="link-out" href="https://pepstepguide.com" target="_blank" rel="noopener noreferrer">pepstepguide.com</a>
      <a class="link-out" href="${esc(href)}" data-act="open-privacy">Privacy policy</a>
      <a class="link-out" href="mailto:support@pepstepguide.com">support@pepstepguide.com</a>
    </section>

    <section class="card" data-food-credits>
      <div class="tiny">Food data</div>
      <p class="disclaimer" data-food-credit>${FOOD_DATA_CREDIT}</p>
      <p class="disclaimer">USDA FoodData Central is a U.S. government work and is in the public domain. Open Food Facts is shared under the Open Database License. Those two lists are stored separately. Foods you add stay in your account.</p>
      <a class="link-out" href="https://fdc.nal.usda.gov/" target="_blank" rel="noopener noreferrer">USDA FoodData Central</a>
      <a class="link-out" href="https://world.openfoodfacts.org/" target="_blank" rel="noopener noreferrer">Open Food Facts</a>
      <a class="link-out" href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">Open Database License</a>
    </section>

    <section class="card">
      <div class="tiny">Not medical advice</div>
      <p class="disclaimer">The information in PepStep is for educational and informational purposes only. It is not a substitute for professional medical advice, diagnosis, or treatment. Always seek the advice of a qualified healthcare provider with questions about a medical condition or before starting a nutrition or training program. If you think you may have a medical emergency, call emergency services immediately.</p>
    </section>

    <section class="card">
      <div class="tiny">On this device</div>
      <p class="disclaimer">${onDeviceCopy(native, platform, cloud)}</p>
      <button class="danger" data-act="reset-data">${cloud.user ? 'Clear local &amp; cloud PepStep data' : 'Clear local PepStep data'}</button>
    </section>
  `;
}
