import { readFileSync } from 'node:fs';
import { defaultState } from '../src/storage.js';
import { renderMore } from '../src/views/more.js';
import { renderLockScreenMock, renderPrimer } from '../src/views/lockScreen.js';
import {
  PRIMER_BODY,
  applyChoice,
  applyPermissionResult,
  dayHasLog,
  daySnapshot,
  macroLine,
  workoutStatus,
  workoutStatusLine,
  msUntilLocalMidnight,
  nextLocalMidnight,
  ringGeometry,
  returningUserPrimer,
  enableLockScreenAction,
  shouldOfferPrimer,
  surfaceAction,
  surfacePayload,
} from '../src/lockscreen/model.js';
import { DAY_SURFACE_KEY, readDayPrefs, writeDayPrefs } from '../src/lockscreen/prefs.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const BANNED = [/glp/i, /peptide/i, /ozempic/i, /medication/i, /\bdos(?:e|ing|age)\b/i, /weight[\s-]*loss/i];

function assertClean(label, text) {
  for (const pattern of BANNED) assert(!pattern.test(text), `${label} includes ${pattern}`);
}

const memory = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
};

assert(shouldOfferPrimer({ asked: false }), 'the primer is offered before a choice');
assert(!shouldOfferPrimer(applyChoice({}, 'later')), 'not now is remembered');
assert(applyChoice({}, 'later').enabled === false, 'not now leaves the lock screen off');
assert(applyPermissionResult({}, 'granted').enabled === true, 'allowing notifications turns the lock screen on');
assert(applyPermissionResult({}, 'denied').choice === 'denied', 'a system denial is remembered');
assert(applyPermissionResult({}, 'denied').enabled === false, 'a system denial does not enable the lock screen');
assert(applyPermissionResult({}, 'web').enabled === true, 'the browser preview can be turned on without an OS prompt');

const store = memory();
writeDayPrefs(applyChoice({}, 'later'), store);
assert(readDayPrefs(store).asked === true, 'the choice is stored on this device');
assert(store.getItem(DAY_SURFACE_KEY).includes('later'), 'not now is the stored choice');

const fresh = defaultState();
const empty = daySnapshot(fresh, '2026-12-07');
assert(empty.calorieLine === '2,200 cal left', `empty day keeps the goal, got ${empty.calorieLine}`);
assert(empty.macroLine === 'P 170g · C 220g · F 70g left', `macros stay in one row, got ${empty.macroLine}`);
assert(empty.workoutLine === 'Workout · not logged', `an empty day is not logged, got ${empty.workoutLine}`);
assert(empty.workoutState === 'not-logged', 'the activity state is not-logged');
assert(empty.progress === 0, 'an empty day has an empty ring');
assert(empty.hasLog === false, 'goals alone are not a log');
assert(surfaceAction({ enabled: true, hasLog: false, running: false, forceStart: false, dayChanged: false }) === 'idle', 'the activity waits for the first log');
assert(surfaceAction({ enabled: true, hasLog: false, running: false, forceStart: true, dayChanged: false }) === 'sync', 'turning it on starts the activity');

const logged = defaultState();
logged.diary['2026-12-07'] = {
  water: 0,
  meals: {
    breakfast: [{ calories: 400, protein: 20, carbs: 40, fat: 10, servings: 1 }],
    lunch: [],
    dinner: [],
    snacks: [],
  },
};
const eaten = daySnapshot(logged, '2026-12-07');
assert(dayHasLog(logged, '2026-12-07'), 'a meal is a log');
assert(eaten.calorieLine === '1,800 cal left', `calories left subtract the meal, got ${eaten.calorieLine}`);
assert(eaten.macroLine === 'P 150g · C 180g · F 60g left', `macros subtract the meal, got ${eaten.macroLine}`);
assert(eaten.proteinLeft === 150 && eaten.carbsLeft === 180 && eaten.fatLeft === 60, 'each macro is tracked');
assert(eaten.progress > 0 && eaten.progress < 1, 'the ring fills with the meal');
assert(eaten.compactLine === '1,800 left', 'the compact line fits the island');
assert(surfaceAction({ enabled: true, hasLog: true, running: false, forceStart: false, dayChanged: false }) === 'sync', 'the first log starts the activity when it is enabled');
assert(surfaceAction({ enabled: false, hasLog: true, running: true, forceStart: false, dayChanged: false }) === 'end', 'turning it off ends the activity');
assert(surfaceAction({ enabled: true, hasLog: true, running: true, forceStart: false, dayChanged: false }) === 'sync', 'later changes update the activity');
assert(surfaceAction({ enabled: true, hasLog: false, running: true, forceStart: false, dayChanged: true }) === 'end', 'midnight ends yesterday’s activity');

const over = defaultState();
over.goals.calories = 100;
over.goals.protein = 10;
over.diary['2026-12-07'] = {
  meals: { breakfast: [{ calories: 180, protein: 12, carbs: 0, fat: 0, servings: 1 }], lunch: [], dinner: [], snacks: [] },
};
const past = daySnapshot(over, '2026-12-07');
assert(past.over === true && past.calorieLine === '80 over', `over the goal reads as over, got ${past.calorieLine}`);
assert(past.progress === 1, 'the ring stays full when the goal is passed');
assert(past.macroLine.includes('P 2g over') && past.macroLine.includes('C 220g') && past.macroLine.includes('F 70g'), `an over macro stays in the row, got ${past.macroLine}`);
assert(!past.macroLine.endsWith(' left'), 'a mixed row does not claim everything is left');

const open = defaultState();
open.activeWorkout = {
  name: 'Leg day',
  day: '2026-12-07',
  startedAt: Date.parse('2026-12-07T14:00:00Z'),
  exercises: [{ name: 'Squat', sets: [{ reps: '8', done: true }, { reps: '', done: false }] }],
};
assert(workoutStatus(open, '2026-12-07') === 'not-finished', 'a started session is not finished');
assert(workoutStatusLine(open, '2026-12-07') === 'Workout · not finished', 'partial logs stay on not finished');
const done = defaultState();
done.workoutHistory = [{ name: 'Leg day', day: '2026-12-07', startedAt: 1, finishedAt: 2 }];
assert(workoutStatusLine(done, '2026-12-07') === 'Workout · logged ✓', 'a finished session is logged with a check');
assert(!workoutStatusLine(done, '2026-12-07').includes('Leg day'), 'the line does not use the session name');
assert(!workoutStatusLine(done, '2026-12-07').includes('min'), 'the line does not show minutes');
const rest = defaultState();
rest.plans = [{ exercises: { kind: 'program', startDate: '2026-12-07', nextIndex: 0, weeks: [{ days: [{ name: 'Rest', rest: true }] }] } }];
assert(workoutStatusLine(rest, '2026-12-07') === 'Workout · not logged', 'a rest day with nothing logged stays not logged');
assert(macroLine({ proteinLeft: 40, carbsLeft: 70, fatLeft: 30 }) === 'P 40g · C 70g · F 30g left', 'the compact macro row matches the example');

const returning = { asked: false, appScreen: true, sheetOpen: false };
assert(returningUserPrimer({ ...returning, osStatus: 'prompt' }) === 'queue', 'a returning user with an unanswered prompt sees the primer');
assert(returningUserPrimer({ ...returning, osStatus: 'granted' }) === 'grant', 'an already granted prompt skips the primer and records the choice');
assert(returningUserPrimer({ ...returning, osStatus: 'denied' }) === 'skip', 'a denied prompt does not show the primer');
assert(returningUserPrimer({ ...returning, asked: true, osStatus: 'prompt' }) === 'skip', 'the primer is not queued again after a choice');
assert(returningUserPrimer({ ...returning, osStatus: 'prompt', appScreen: false }) === 'wait', 'the primer waits until the app screen is showing');
assert(returningUserPrimer({ ...returning, osStatus: 'prompt', sheetOpen: true }) === 'wait', 'the primer waits until no other sheet is open');
assert(returningUserPrimer({ ...returning, osStatus: 'web' }) === 'wait', 'the browser does not treat a preview as the system prompt');
const grantedPrefs = applyPermissionResult({ asked: false, enabled: false, choice: '' }, 'granted');
assert(grantedPrefs.asked && grantedPrefs.enabled, 'granting marks the primer asked and the lock screen enabled');
assert(enableLockScreenAction('prompt') === 'request', 'the lock screen switch asks the system when permission is still a prompt');
assert(enableLockScreenAction('denied') === 'settings', 'a denied switch points to Settings instead of the primer');
const deniedMore = renderMore(defaultState(), { authEmail: '' }, { configured: false, status: 'unconfigured', user: null }, {
  native: true,
  platform: 'ios',
  osStatus: 'denied',
});
assert(deniedMore.includes('Turn them on in Settings'), 'More explains how to turn notifications on in Settings');
assert(!deniedMore.includes('data-notify-primer'), 'the settings hint is not the primer');

const ring = ringGeometry(0.25);
assert(ring.offset < ring.circ && ring.offset > 0, 'the ring uses the same dash geometry as Home');

const now = new Date(2026, 11, 7, 15, 4, 0);
const midnight = nextLocalMidnight(now);
assert(midnight.getDate() === 8 && midnight.getHours() === 0 && midnight.getMinutes() === 0, 'midnight is the next local midnight');
assert(msUntilLocalMidnight(now) > 0, 'there is time left until midnight');
const payload = surfacePayload(eaten, now);
assert(payload.dismissAt === midnight.getTime(), 'the native payload ends at local midnight');
assert(payload.day === '2026-12-07', 'the payload names the day');
assert(payload.macroLine === eaten.macroLine && payload.workoutLine === 'Workout · not logged', 'native updates carry macros and the workout state');
assert(payload.workoutState === 'not-logged', 'the activity content records the workout state');
assert(payload.carbsLeft === 180 && payload.fatLeft === 60, 'carbs and fat travel with the activity');

const primer = renderPrimer();
assert(primer.includes(PRIMER_BODY), 'the primer uses the lock-screen sentence');
assert(primer.includes('Not now'), 'the primer offers not now');
assert(primer.includes('data-act="notify-allow"'), 'turn on is a real control');
assert(primer.includes('Longevity is Movement'), 'the primer keeps the motto');
assertClean('primer', primer);

const mock = renderLockScreenMock(eaten, now);
assert(mock.includes('data-lock-preview'), 'the browser has a lock-screen preview');
assert(mock.includes('1,800 cal left'), 'the preview shows calories left');
assert(mock.includes('P 150g · C 180g · F 60g left'), 'the preview shows protein, carbs, and fat');
assert(mock.includes('Workout · not logged'), 'the preview shows the workout line');
assert(mock.includes('lock-macros') && mock.includes('lock-workout'), 'macros and workout are separate lines');
assert(mock.includes('ring-fg'), 'the preview uses the Home ring');
assert(mock.includes('stroke-dashoffset'), 'the preview ring shows progress');
assertClean('mock', mock);

const web = renderMore(fresh, { authEmail: '' }, { configured: false, status: 'unconfigured', user: null });
assert(web.includes('data-lock-preview'), 'More on the web shows the preview');
assert(web.includes('data-act="toggle-day-surface"'), 'More has the lock-screen switch');
assert(web.includes('2,200 cal left'), 'the preview uses today’s goal');
assert(web.includes('P 170g · C 220g · F 70g left'), 'More shows the macro row');
assert(web.includes('Workout · not logged'), 'More shows the workout line');
assertClean('more', web);

const native = renderMore(fresh, { authEmail: '' }, { configured: false, status: 'unconfigured', user: null }, {
  native: true,
  platform: 'ios',
});
assert(!native.includes('data-lock-preview'), 'the native app does not show the browser preview');
assert(native.includes('Lock screen'), 'native More still has the switch');

const root = new URL('../', import.meta.url);
const plist = readFileSync(new URL('ios/App/App/Info.plist', root), 'utf8');
assert(plist.includes('<key>NSSupportsLiveActivities</key>') && plist.includes('<true/>'), 'the app supports Live Activities');
const project = readFileSync(new URL('ios/App/App.xcodeproj/project.pbxproj', root), 'utf8');
assert(!project.includes('DEVELOPMENT_TEAM'), 'the Xcode project does not commit a development team');
assert(project.includes('com.pepstep.app.widgets'), 'the extension bundle id stays under com.pepstep.app');
assert(project.includes('PepStepWidgets'), 'the widget extension target is in the project');
assert(project.includes('IPHONEOS_DEPLOYMENT_TARGET = 16.1'), 'the extension requires iOS 16.1');
assert(project.includes('PRODUCT_BUNDLE_IDENTIFIER = com.pepstep.app;'), 'the app bundle id is unchanged');
const marketing = [...project.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((match) => match[1]);
const builds = [...project.matchAll(/CURRENT_PROJECT_VERSION = ([^;]+);/g)].map((match) => match[1]);
assert(marketing.length === 4 && new Set(marketing).size === 1 && marketing[0] === '1.3', 'App and PepStepWidgets share marketing version 1.3');
assert(builds.length === 4 && new Set(builds).size === 1 && builds[0] === '4', 'App and PepStepWidgets share build 4');
const plugin = readFileSync(new URL('ios/App/App/PepStepLiveActivityPlugin.swift', root), 'utf8');
assert(plugin.includes('staleDate'), 'updates mark the activity stale at midnight');
assert(plugin.includes('pushType: nil'), 'v1 does not use a push server');
assert(plugin.includes('#available(iOS 16.1'), 'older iOS skips ActivityKit');
assert(plugin.includes('workoutState'), 'the activity content carries the workout state');
const widget = readFileSync(new URL('ios/App/PepStepWidgets/PepStepDayLiveActivity.swift', root), 'utf8');
assert(widget.includes('compactLeading') && widget.includes('minimal:'), 'Dynamic Island has compact and minimal views');
assert(widget.includes('Text(context.state.compactLine)'), 'compact and minimal stay on calories');
assert(widget.includes('state.macroLine') && widget.includes('state.workoutLine'), 'the expanded and lock-screen views show macros and the workout');
assert(widget.includes('activityBackgroundTint') && widget.includes('activitySystemActionForegroundColor'), 'the live activity sets an explicit background and action color');
assert(widget.includes('0x0A2540') && widget.includes('0xFFFFFF') && widget.includes('0xA8C5DB'), 'lock-screen colors are the brand navy, white, and light accent');
assert(widget.includes('0x7DCEA0'), 'the logged checkmark uses a fixed green');
const manifest = readFileSync(new URL('android/app/src/main/AndroidManifest.xml', root), 'utf8');
assert(manifest.includes('android.permission.POST_NOTIFICATIONS'), 'Android 13+ can ask for notification permission');
const android = readFileSync(new URL('android/app/src/main/java/com/pepstep/app/PepStepLiveActivityPlugin.java', root), 'utf8');
assert(android.includes('setOngoing(true)') && android.includes('IMPORTANCE_LOW') && android.includes('setTimeoutAfter'), 'Android uses a quiet ongoing notification that ends at midnight');
assert(android.includes('setProgress'), 'Android shows ring progress as a progress bar');
assert(android.includes('macroLine') && android.includes('workoutLine'), 'Android shows macros and the workout');
const spm = readFileSync(new URL('ios/App/CapApp-SPM/Package.swift', root), 'utf8');
assert(spm.includes('CapacitorLocalNotifications'), 'notification permission uses the Capacitor local notifications plugin');
const bridge = readFileSync(new URL('ios/App/CapApp-SPM/Sources/CapApp-SPM/CapApp-SPM.swift', root), 'utf8');
assert(bridge.includes('open class PepStepBridgeViewController'), 'the bridge controller can be subclassed from the app target');
assert(bridge.includes('open override func capacitorDidLoad()'), 'capacitorDidLoad can be overridden outside CapApp-SPM');

console.log('lock screen checks passed');
