import { esc } from '../utils.js';
import { ONBOARDING_FLOW, progressFor } from '../onboarding.js';
import { calorieFloor } from '../tdee.js';
import { previewWeek } from '../planBuild.js';

const ESTIMATE_NOTE = 'Estimates only, not medical advice.';

function bar(stepId) {
  const progress = progressFor(stepId);
  if (!progress) return '';
  return `
    <div class="onboard-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${progress.total}" aria-valuenow="${progress.index}" aria-label="Step ${progress.index} of ${progress.total}">
      <span style="width:${progress.pct}%"></span>
    </div>
  `;
}

function nav({ showBack, showSkip, stepId }) {
  const back = showBack
    ? `<button type="button" class="onboard-back" data-act="onboard-back">Back</button>`
    : `<span class="onboard-back" aria-hidden="true"></span>`;
  const skip = showSkip
    ? `<button type="button" class="onboard-skip" data-act="onboard-skip">Skip</button>`
    : `<span aria-hidden="true"></span>`;
  return `<div class="onboard-nav">${back}${bar(stepId)}${skip}</div>`;
}

function choiceScreen() {
  return `
    <div class="onboard welcome" data-onboarding data-onboard-step="choice">
      <div class="onboard-main">
        <p class="tiny">Welcome</p>
        <h1>PepStep</h1>
        <p class="onboard-motto">Longevity is Movement</p>
        <p class="onboard-owned">Family owned · Veteran owned</p>
        <p class="onboard-lead">New here? A few questions set a daily calorie goal. Already with us? Sign in.</p>
      </div>
      <div class="onboard-actions">
        <button type="button" class="primary-btn" data-act="onboard-new">New here?</button>
        <button type="button" class="onboard-secondary welcome-alt" data-act="onboard-go-signin">Sign in</button>
      </div>
    </div>
  `;
}

function shell({ stepId, title, lead, body, action, notice, welcome = false, showBack = true, showSkip = false }) {
  return `
    <div class="onboard${welcome ? ' welcome' : ''}" data-onboarding data-onboard-step="${esc(stepId)}">
      ${nav({ showBack, showSkip, stepId })}
      <div class="onboard-main">
        <h1>${title}</h1>
        ${lead ? `<p class="onboard-lead">${lead}</p>` : ''}
        ${body || ''}
        ${notice ? `<p class="warn" data-onboard-notice>${esc(notice)}</p>` : ''}
      </div>
      ${action ? `<div class="onboard-actions">${action}</div>` : ''}
    </div>
  `;
}

function continueButton(label = 'Continue') {
  return `<button type="button" class="primary-btn" data-act="onboard-next">${label}</button>`;
}

function unitToggle(units) {
  return `
    <div class="unit-toggle" role="group" aria-label="Units">
      <button type="button" class="${units === 'us' ? 'on' : ''}" data-act="onboard-units" data-unit="us">lb / ft·in</button>
      <button type="button" class="${units === 'metric' ? 'on' : ''}" data-act="onboard-units" data-unit="metric">kg / cm</button>
    </div>
  `;
}

function choiceButtons(stepId, options, selected) {
  return `
    <div class="onboard-options">
      ${options
        .map((option) => {
          const on = selected === option.id;
          return `
            <button type="button" class="onboard-option${on ? ' selected' : ''}" data-act="onboard-option" data-id="${esc(option.id)}" aria-pressed="${on ? 'true' : 'false'}">
              <span>${esc(option.label)}</span>
              ${option.hint ? `<small>${esc(option.hint)}</small>` : ''}
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function ageScreen(draft, notice) {
  return shell({
    stepId: 'age',
    title: 'How old are you?',
    lead: 'Age is part of the calorie estimate.',
    notice,
    body: `
      <div class="field">
        <label for="onboard-age">Age</label>
        <input id="onboard-age" inputmode="numeric" data-keep="onboard-age" data-act="onboard-age" value="${esc(draft.age ?? '')}" />
      </div>
    `,
    action: continueButton(),
  });
}

function sexScreen(draft) {
  return shell({
    stepId: 'sex',
    title: "What's your gender?",
    body: choiceButtons('sex', [
      { id: 'male', label: 'Male' },
      { id: 'female', label: 'Female' },
    ], draft.sex),
  });
}

function heightScreen(draft, notice) {
  const metric = draft.units === 'metric';
  const fields = metric
    ? `<div class="field"><label for="height-cm">Centimeters</label><input id="height-cm" inputmode="decimal" data-keep="height-cm" data-act="onboard-cm" value="${esc(draft.heightCmText || '')}" /></div>`
    : `<div class="split-fields">
        <div class="field"><label for="height-ft">Feet</label><input id="height-ft" inputmode="numeric" data-keep="height-ft" data-act="onboard-ft" value="${esc(draft.heightFeet || '')}" /></div>
        <div class="field"><label for="height-in">Inches</label><input id="height-in" inputmode="decimal" data-keep="height-in" data-act="onboard-in" value="${esc(draft.heightInches || '')}" /></div>
      </div>`;
  return shell({
    stepId: 'height',
    title: 'How tall are you?',
    notice,
    body: `${unitToggle(draft.units)}${fields}`,
    action: continueButton(),
  });
}

function weightScreen(draft, notice) {
  const metric = draft.units === 'metric';
  return shell({
    stepId: 'weight',
    title: 'What do you weigh?',
    notice,
    body: `
      ${unitToggle(draft.units)}
      <div class="field">
        <label for="onboard-weight">${metric ? 'Kilograms' : 'Pounds'}</label>
        <input id="onboard-weight" inputmode="decimal" data-keep="onboard-weight" data-act="onboard-weight" value="${esc(draft.weightText || '')}" />
      </div>
    `,
    action: continueButton(),
  });
}

function activityScreen(draft) {
  return shell({
    stepId: 'activity',
    title: 'How active are you outside workouts?',
    body: choiceButtons('activity', [
      { id: 'sedentary', label: 'Sedentary / desk', hint: 'Most of the day sitting.' },
      { id: 'light', label: 'Lightly active', hint: 'On your feet for some of the day.' },
      { id: 'moderate', label: 'Moderately active', hint: 'On your feet for much of the day.' },
      { id: 'very', label: 'Very active', hint: 'Physical work, or on your feet most of the day.' },
    ], draft.activity),
  });
}

function exerciseScreen(draft) {
  return shell({
    stepId: 'exercise',
    title: 'How many days a week do you exercise?',
    body: choiceButtons('exercise', [
      { id: '0-1', label: '0–1' },
      { id: '2-3', label: '2–3' },
      { id: '4-5', label: '4–5' },
      { id: '6-7', label: '6–7' },
    ], draft.exerciseDays),
  });
}

function resultsScreen(draft) {
  const kcal = Number(draft.maintenance) || 0;
  return shell({
    stepId: 'results',
    title: 'Your maintenance calories',
    lead: 'This is about what you burn in a full day, from your size and how active you are.',
    body: `
      <p class="onboard-kcal" data-maintenance>${kcal.toLocaleString()} kcal/day</p>
      <p class="onboard-note">${ESTIMATE_NOTE}</p>
    `,
    action: continueButton(),
  });
}

function goalScreen(draft) {
  return shell({
    stepId: 'goal',
    title: 'What should the calorie goal do?',
    body: choiceButtons('goal', [
      { id: 'lose', label: 'Lose weight' },
      { id: 'maintain', label: 'Maintain' },
      { id: 'gain', label: 'Gain weight' },
    ], draft.goal),
  });
}

function paceScreen(draft) {
  const metric = draft.units === 'metric';
  const options = metric
    ? [
        { id: '0.25', label: '0.25 kg a week' },
        { id: '0.5', label: '0.5 kg a week' },
      ]
    : [
        { id: '0.5', label: '0.5 lb a week' },
        { id: '1', label: '1 lb a week' },
      ];
  return shell({
    stepId: 'pace',
    title: draft.goal === 'gain' ? 'How quickly do you want to gain?' : 'How quickly do you want to lose?',
    lead: 'A steady pace is easier to keep. About 500 kcal a day lines up with 1 lb a week.',
    body: choiceButtons('pace', options, draft.pace == null ? '' : String(draft.pace)),
  });
}

function targetScreen(draft, { edit }) {
  const kcal = Number(draft.calorieTarget) || 0;
  const floor = calorieFloor(draft.sex);
  const note = draft.clamped
    ? `This estimate stays at ${floor.toLocaleString()} kcal a day, so the target was raised to that.`
    : draft.goal === 'maintain'
      ? 'This matches your maintenance estimate.'
      : 'This is the daily calorie goal the diary will use.';
  return shell({
    stepId: 'target',
    title: 'Your daily calorie target',
    lead: note,
    body: `
      <p class="onboard-kcal" data-calorie-target>${kcal.toLocaleString()} kcal/day</p>
      <p class="onboard-note">${ESTIMATE_NOTE}</p>
    `,
    action: continueButton(edit === 'calories' ? 'Save' : 'Continue'),
  });
}

function planOfferScreen() {
  return shell({
    stepId: 'plan-offer',
    title: 'Want a workout plan built for you?',
    lead: 'Sixteen weeks, starting this week. You can skip this.',
    body: `
      <div class="onboard-options">
        <button type="button" class="onboard-option" data-act="onboard-plan" data-id="yes">Yes</button>
        <button type="button" class="onboard-option" data-act="onboard-plan" data-id="no">Not now</button>
      </div>
    `,
  });
}

function simpleOptions(stepId, title, options, selected, { skip = false } = {}) {
  return shell({
    stepId,
    title,
    showSkip: skip,
    body: choiceButtons(stepId, options, selected),
  });
}

function skipMovesScreen(draft) {
  const options = [
    { id: 'jumping', label: 'Jumping' },
    { id: 'running', label: 'Running' },
    { id: 'overhead', label: 'Overhead lifts' },
    { id: 'floor', label: 'Floor work' },
    { id: 'none', label: 'None' },
  ];
  return shell({
    stepId: 'skip-moves',
    title: 'Any movements to skip?',
    lead: 'Optional. This is a preference for the plan, not a limitation we diagnose.',
    showSkip: true,
    body: `
      <div class="onboard-options">
        ${options
          .map((option) => {
            const on = (draft.skipMoves || []).includes(option.id);
            return `<button type="button" class="onboard-option${on ? ' selected' : ''}" data-act="onboard-skip-move" data-id="${option.id}" aria-pressed="${on ? 'true' : 'false'}"><span>${esc(option.label)}</span></button>`;
          })
          .join('')}
      </div>
    `,
    action: continueButton(),
  });
}

function previewScreen(plan, startDate, { edit }) {
  const rows = plan ? previewWeek(plan, startDate) : [];
  const body = rows.length
    ? `<ul class="plan-preview">${rows
        .map(
          (day) => `
          <li>
            <strong>${esc(day.date)} · ${esc(day.name)}</strong>
            <span>${day.rest ? 'Rest' : esc(day.exercises.join(' · '))}</span>
          </li>`
        )
        .join('')}</ul>`
    : '<p class="muted">Your week will show here.</p>';
  return shell({
    stepId: 'preview',
    title: 'Your week',
    lead: 'The 16-week plan starts today and repeats this kind of week.',
    body,
    action: continueButton(edit === 'plan' ? 'Save plan' : 'Continue'),
  });
}

function passwordField({ id, label, value, show, autocomplete, error, act }) {
  return `
    <div class="field">
      <label for="${id}">${label}</label>
      <div class="password-row">
        <input id="${id}" type="${show ? 'text' : 'password'}" autocomplete="${autocomplete}" data-keep="${act}" data-act="${act}" value="${esc(value || '')}" />
        <button type="button" class="text-btn" data-act="toggle-password" data-which="${act}">${show ? 'Hide' : 'Show'}</button>
      </div>
      ${error ? `<p class="field-error" data-field-error>${esc(error)}</p>` : ''}
    </div>
  `;
}

function authScreen({ mode, notice, sending, sent, sentKind, email, privacyHref, password, password2, showPassword, showPassword2, fieldErrors = {} }) {
  const privacy = `<a class="privacy-inline" href="${esc(privacyHref)}" data-act="open-privacy">Privacy policy</a>`;
  const signup = mode === 'signup';
  if (mode === 'forgot') {
    return shell({
      stepId: 'forgot',
      title: 'Forgot password?',
      lead: sent
        ? `Check your email for a link to set a new password${email ? ` (${esc(email)})` : ''}.`
        : 'We will email you a link to choose a new password.',
      showBack: true,
      body: sent
        ? ''
        : `
        <form data-onboard-auth data-intent="forgot">
          <div class="field">
            <label for="onboard-email">Email</label>
            <input id="onboard-email" type="email" inputmode="email" autocomplete="email" data-act="auth-email" placeholder="you@email.com" value="${esc(email || '')}" />
            ${fieldErrors.email ? `<p class="field-error" data-field-error>${esc(fieldErrors.email)}</p>` : ''}
          </div>
          <button class="primary-btn" type="submit" ${sending ? 'disabled' : ''}>${sending ? 'Sending…' : 'Send reset email'}</button>
        </form>
      `,
      notice,
      action: sent ? `<button type="button" class="primary-btn" data-act="onboard-enter">Continue to PepStep</button>` : `<p class="disclaimer">${privacy}</p>`,
    });
  }
  if (mode === 'reset') {
    return shell({
      stepId: 'reset',
      title: 'Set a new password',
      lead: 'Choose a password with at least 8 characters.',
      showBack: false,
      body: `
        <form data-onboard-auth data-intent="reset">
          ${passwordField({
            id: 'auth-new-password',
            label: 'New password',
            value: password,
            show: showPassword,
            autocomplete: 'new-password',
            error: fieldErrors.password,
            act: 'auth-password',
          })}
          ${passwordField({
            id: 'auth-confirm-reset',
            label: 'Confirm password',
            value: password2,
            show: showPassword2,
            autocomplete: 'new-password',
            error: fieldErrors.confirm,
            act: 'auth-password2',
          })}
          <button class="primary-btn" type="submit" ${sending ? 'disabled' : ''}>${sending ? 'Saving…' : 'Save password'}</button>
        </form>
      `,
      notice,
    });
  }
  if (sent) {
    const confirm = sentKind === 'confirm';
    const link = sentKind === 'link';
    return shell({
      stepId: signup ? 'signup' : 'signin',
      title: 'Check your email',
      lead: confirm
        ? `Check your email to confirm your account${email ? ` (${esc(email)})` : ''}. Then you can sign in.`
        : link
          ? `Check your email for a sign-in link${email ? ` (${esc(email)})` : ''}. You can use PepStep while you wait.`
          : `Check your email${email ? ` (${esc(email)})` : ''}.`,
      showBack: false,
      body: '',
      action: `<button type="button" class="primary-btn" data-act="onboard-enter">Continue to PepStep</button><p class="disclaimer">${privacy}</p>`,
    });
  }
  return shell({
    stepId: signup ? 'signup' : 'signin',
    title: signup ? 'Create your account' : 'Sign in',
    lead: signup
      ? 'Save your diary, calorie goal, and plan. An account is optional.'
      : 'Use the email and password on your PepStep account.',
    showBack: true,
    body: `
      <form data-onboard-auth data-intent="${signup ? 'signup' : 'signin'}">
        <div class="field">
          <label for="onboard-email">Email</label>
          <input id="onboard-email" type="email" inputmode="email" autocomplete="email" data-act="auth-email" placeholder="you@email.com" value="${esc(email || '')}" />
          ${fieldErrors.email ? `<p class="field-error" data-field-error>${esc(fieldErrors.email)}</p>` : ''}
        </div>
        ${passwordField({
          id: signup ? 'signup-password' : 'signin-password',
          label: 'Password',
          value: password,
          show: showPassword,
          autocomplete: signup ? 'new-password' : 'current-password',
          error: fieldErrors.password,
          act: 'auth-password',
        })}
        ${
          signup
            ? passwordField({
                id: 'signup-confirm',
                label: 'Confirm password',
                value: password2,
                show: showPassword2,
                autocomplete: 'new-password',
                error: fieldErrors.confirm,
                act: 'auth-password2',
              })
            : `<button type="button" class="text-btn onboard-quiet" data-act="onboard-forgot">Forgot password?</button>`
        }
        <button class="primary-btn" type="submit" ${sending ? 'disabled' : ''}>${sending ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</button>
      </form>
      <button type="button" class="text-btn onboard-quiet" data-act="onboard-email-link">Email me a link</button>
      ${
        signup
          ? `<button type="button" class="onboard-secondary" data-act="onboard-go-signin">Sign in instead</button>`
          : `<button type="button" class="onboard-secondary" data-act="onboard-new">New here?</button>`
      }
      <button type="button" class="text-btn onboard-quiet" data-act="onboard-leave">Use PepStep without an account</button>
      <p class="disclaimer">${privacy}</p>
    `,
    notice,
  });
}

export function renderOnboardingWait() {
  return `
    <div class="onboard welcome" data-onboarding-wait>
      <div class="onboard-main">
        <h1>PepStep</h1>
        <p class="onboard-motto">Longevity is Movement</p>
      </div>
    </div>
  `;
}

export function renderOnboarding({
  stepIndex = 0,
  panel = '',
  draft = {},
  notice = '',
  privacyHref = '/privacy',
  sending = false,
  sent = false,
  email = '',
  password = '',
  password2 = '',
  showPassword = false,
  showPassword2 = false,
  fieldErrors = {},
  sentKind = '',
  edit = '',
  plan = null,
  startDate = '',
} = {}) {
  if (panel === 'signin' || panel === 'forgot' || panel === 'reset') {
    return authScreen({
      mode: panel,
      notice,
      sending,
      sent,
      sentKind,
      email,
      privacyHref,
      password,
      password2,
      showPassword,
      showPassword2,
      fieldErrors,
    });
  }
  const index = Math.min(Math.max(Number(stepIndex) || 0, 0), ONBOARDING_FLOW.length - 1);
  const step = ONBOARDING_FLOW[index];
  if (step.id === 'choice') return choiceScreen();
  if (step.id === 'age') return ageScreen(draft, notice);
  if (step.id === 'sex') return sexScreen(draft);
  if (step.id === 'height') return heightScreen(draft, notice);
  if (step.id === 'weight') return weightScreen(draft, notice);
  if (step.id === 'activity') return activityScreen(draft);
  if (step.id === 'exercise') return exerciseScreen(draft);
  if (step.id === 'results') return resultsScreen(draft);
  if (step.id === 'goal') return goalScreen(draft);
  if (step.id === 'pace') return paceScreen(draft);
  if (step.id === 'target') return targetScreen(draft, { edit });
  if (step.id === 'plan-offer') return planOfferScreen();
  if (step.id === 'train-goal') {
    return simpleOptions('train-goal', 'What do you want training to do?', [
      { id: 'strength', label: 'Build strength' },
      { id: 'endurance', label: 'Improve endurance and cardio' },
      { id: 'fitness', label: 'General fitness and longevity' },
      { id: 'mobility', label: 'Mobility' },
    ], draft.trainGoal, { skip: true });
  }
  if (step.id === 'experience') {
    return simpleOptions('experience', 'How much training experience do you have?', [
      { id: 'new', label: 'New to training' },
      { id: 'some', label: 'Some experience' },
      { id: 'experienced', label: 'Experienced' },
    ], draft.experience, { skip: true });
  }
  if (step.id === 'plan-days') {
    return simpleOptions('plan-days', 'How many days a week do you want to train?', [
      { id: '2', label: '2' },
      { id: '3', label: '3' },
      { id: '4', label: '4' },
      { id: '5', label: '5' },
      { id: '6', label: '6' },
    ], draft.planDays == null ? '' : String(draft.planDays), { skip: true });
  }
  if (step.id === 'session') {
    return simpleOptions('session', 'How long is a session?', [
      { id: '15', label: '15 min' },
      { id: '30', label: '30 min' },
      { id: '45', label: '45 min' },
      { id: '60', label: '60 min' },
      { id: '90', label: '90 min' },
    ], draft.sessionMinutes == null ? '' : String(draft.sessionMinutes), { skip: true });
  }
  if (step.id === 'equipment') {
    return simpleOptions('equipment', 'Where do you train?', [
      { id: 'home-none', label: 'Home, no equipment' },
      { id: 'home-weights', label: 'Home, with dumbbells or bands' },
      { id: 'gym', label: 'Full gym' },
      { id: 'outdoors', label: 'Outdoors or walking' },
    ], draft.equipment, { skip: true });
  }
  if (step.id === 'cardio') {
    return simpleOptions('cardio', 'What cardio do you prefer?', [
      { id: 'walking', label: 'Walking' },
      { id: 'running', label: 'Running' },
      { id: 'cycling', label: 'Cycling' },
      { id: 'rowing', label: 'Rowing' },
      { id: 'treadmill', label: 'Treadmill intervals' },
      { id: 'none', label: 'None' },
    ], draft.cardio, { skip: true });
  }
  if (step.id === 'skip-moves') return skipMovesScreen(draft);
  if (step.id === 'preview') return previewScreen(plan, startDate, { edit });
  return authScreen({
    mode: 'signup',
    notice,
    sending,
    sent,
    sentKind,
    email,
    privacyHref,
    password,
    password2,
    showPassword,
    showPassword2,
    fieldErrors,
  });
}
