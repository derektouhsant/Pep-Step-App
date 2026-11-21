import { esc } from '../utils.js';
import { ONBOARDING_FLOW, questionSteps } from '../onboarding.js';

function progress(step) {
  const questions = questionSteps();
  const index = questions.findIndex((item) => item.id === step.id);
  if (index < 0) return '';
  const pct = Math.round(((index + 1) / questions.length) * 100);
  return `
    <div class="onboard-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${questions.length}" aria-valuenow="${index + 1}" aria-label="Question ${index + 1} of ${questions.length}">
      <span style="width:${pct}%"></span>
    </div>
  `;
}

function nav({ showBack, showSkip, step }) {
  const back = showBack
    ? `<button type="button" class="onboard-back" data-act="onboard-back">Back</button>`
    : `<span class="onboard-back" aria-hidden="true"></span>`;
  const skip = showSkip
    ? `<button type="button" class="onboard-skip" data-act="onboard-skip">Skip</button>`
    : `<span class="onboard-back" aria-hidden="true"></span>`;
  return `
    <div class="onboard-nav">
      ${back}
      ${progress(step)}
      ${skip}
    </div>
  `;
}

function selected(draft, step, option) {
  if (step.field === 'daysPerWeek') return String(draft.daysPerWeek ?? '') === option.id;
  return draft[step.field] === option.id;
}

function options(step, draft) {
  const grid = step.id === 'days' ? ' days' : '';
  return `
    <div class="onboard-options${grid}">
      ${step.options
        .map((option) => {
          const on = selected(draft, step, option);
          return `
            <button type="button" class="onboard-option${on ? ' selected' : ''}" data-act="onboard-option" data-id="${esc(option.id)}" aria-pressed="${on ? 'true' : 'false'}">
              <span>${esc(option.label)}</span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function choiceScreen() {
  return `
    <div class="onboard welcome" data-onboarding data-onboard-step="choice">
      <div class="onboard-main">
        <p class="tiny">Welcome</p>
        <h1>PepStep</h1>
        <p class="onboard-motto">Longevity is Movement</p>
        <p class="onboard-owned">Family owned · Veteran owned</p>
        <p class="onboard-lead">New here? A few quick questions, then you can create an account. Already with us? Sign in.</p>
      </div>
      <div class="onboard-actions">
        <button type="button" class="primary-btn" data-act="onboard-new">New here?</button>
        <button type="button" class="onboard-secondary welcome-alt" data-act="onboard-go-signin">Sign in</button>
      </div>
    </div>
  `;
}

function questionScreen(step, draft, { edit }) {
  const text = step.kind === 'text';
  return `
    <div class="onboard" data-onboarding data-onboard-step="${esc(step.id)}">
      ${nav({ showBack: true, showSkip: true, step })}
      <div class="onboard-main">
        <h1>${esc(step.title)}</h1>
        ${step.hint ? `<p class="muted">${esc(step.hint)}</p>` : ''}
        ${
          text
            ? `<div class="field">
                <label for="onboard-name">First name</label>
                <input id="onboard-name" type="text" autocomplete="given-name" maxlength="40" data-keep="onboard-name" data-act="onboard-name" value="${esc(draft.firstName || '')}" />
              </div>`
            : options(step, draft)
        }
      </div>
      <div class="onboard-actions">
        <button type="button" class="primary-btn" data-act="onboard-next">${edit && step.id === 'units' ? 'Save' : 'Continue'}</button>
      </div>
    </div>
  `;
}

function authScreen({ mode, notice, sending, sent, email, privacyHref, edit }) {
  const privacy = `<a class="privacy-inline" href="${esc(privacyHref)}" data-act="open-privacy">Privacy policy</a>`;
  const signup = mode === 'signup';
  if (sent) {
    return `
      <div class="onboard" data-onboarding data-onboard-step="${signup ? 'signup' : 'signin'}">
        ${nav({ showBack: false, showSkip: true, step: { id: signup ? 'signup' : 'signin' } })}
        <div class="onboard-main">
          <h1>Check your email</h1>
          <p class="onboard-lead">${signup ? 'We sent a link to create your account' : 'We sent a sign-in link'}${email ? ` to ${esc(email)}` : ''}. Open it on this device. You can use PepStep while you wait.</p>
          ${notice ? `<p class="account-notice" data-onboard-notice>${esc(notice)}</p>` : ''}
        </div>
        <div class="onboard-actions">
          <button type="button" class="primary-btn" data-act="onboard-enter">Continue to PepStep</button>
          <p class="disclaimer">${privacy}</p>
        </div>
      </div>
    `;
  }
  return `
    <div class="onboard" data-onboarding data-onboard-step="${signup ? 'signup' : 'signin'}">
      ${nav({ showBack: true, showSkip: true, step: { id: signup ? 'signup' : 'signin' } })}
      <div class="onboard-main">
        <h1>${signup ? 'Create your account' : 'Sign in'}</h1>
        <p class="onboard-lead">${
          signup
            ? 'Save your diary, workouts, and these answers on any device. We email you a link. No password.'
            : 'Use the email on your PepStep account. We will send a sign-in link. No password.'
        }</p>
        <form data-onboard-auth data-intent="${signup ? 'signup' : 'signin'}">
          <div class="field">
            <label for="onboard-email">Email</label>
            <input id="onboard-email" type="email" inputmode="email" autocomplete="email" data-act="auth-email" placeholder="you@email.com" value="${esc(email || '')}" />
          </div>
          <button class="primary-btn" type="submit" ${sending ? 'disabled' : ''}>${
            sending ? 'Sending link…' : signup ? 'Create account' : 'Email me a magic link'
          }</button>
        </form>
        ${
          signup
            ? `<button type="button" class="onboard-secondary" data-act="onboard-go-signin">Sign in instead</button>`
            : `<button type="button" class="onboard-secondary" data-act="onboard-new">New here?</button>`
        }
        ${edit ? '' : `<button type="button" class="text-btn onboard-quiet" data-act="onboard-skip">Use PepStep without an account</button>`}
        <p class="disclaimer">${privacy}</p>
        ${notice ? `<p class="warn" data-onboard-notice>${esc(notice)}</p>` : ''}
      </div>
    </div>
  `;
}

export function renderOnboardingWait() {
  return `
    <div class="onboard welcome" data-onboarding-wait>
      <div class="onboard-main">
        <h1>PepStep</h1>
        <p class="onboard-motto">Longevity is Movement</p>
        <p class="onboard-owned">Family owned · Veteran owned</p>
      </div>
    </div>
  `;
}

export function renderOnboarding({
  stepIndex = 0,
  panel = '',
  draft,
  notice = '',
  privacyHref = '/privacy',
  sending = false,
  sent = false,
  email = '',
  edit = false,
} = {}) {
  const answers = { firstName: '', ...(draft || {}) };
  if (panel === 'signin') {
    return authScreen({ mode: 'signin', notice, sending, sent, email, privacyHref, edit });
  }
  const index = Math.min(Math.max(Number(stepIndex) || 0, 0), ONBOARDING_FLOW.length - 1);
  const step = ONBOARDING_FLOW[index];
  if (step.id === 'choice') return choiceScreen();
  if (step.id === 'signup') return authScreen({ mode: 'signup', notice, sending, sent, email, privacyHref, edit });
  return questionScreen(step, answers, { edit });
}
