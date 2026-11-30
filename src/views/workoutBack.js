import { icons } from '../icons.js';
import { esc } from '../utils.js';

export function renderBackLink(label, act) {
  return `<button type="button" class="back-link" data-act="${esc(act)}">${icons.chevL}<span>${esc(label)}</span></button>`;
}

export function renderScreenBack(label, act = 'workout-home') {
  return `<div class="screen-back">${renderBackLink(label, act)}</div>`;
}

export function workoutBackLabel(ui = {}) {
  if (ui.workoutView === 'browse' && (ui.builderReturn === 'from-builder' || ui.browseReturn === 'logger')) {
    return 'Back';
  }
  return 'Workouts';
}

/**
 * One step back inside Workouts. Never clears the in-progress workout;
 * the caller leaves activeWorkout in place so Workouts can offer Resume.
 */
export function workoutBackStep({ workoutView, browseReturn, builderReturn, hasActiveWorkout } = {}) {
  if (workoutView === 'browse' && builderReturn === 'from-builder') {
    return { workoutView: 'builder', builderReturn: 'workout', browseReturn: 'home' };
  }
  if (workoutView === 'browse' && browseReturn === 'logger' && hasActiveWorkout) {
    return { workoutView: 'logger', browseReturn: 'logger' };
  }
  if (workoutView && workoutView !== 'home') {
    return { workoutView: 'home', browseReturn: 'home', builderReturn: 'workout' };
  }
  return null;
}

export function workoutsTabResets(ui = {}) {
  if (ui.workoutView === 'logger') return true;
  if (ui.workoutView === 'browse' && ui.browseReturn === 'logger') return true;
  if (ui.sheet?.type === 'custom-exercise' && ui.sheet.returnToLogger) return true;
  return false;
}

export function exerciseFormReturnsToLogger(sheet, hasActiveWorkout) {
  return Boolean(sheet?.type === 'custom-exercise' && sheet.returnToLogger && hasActiveWorkout);
}
