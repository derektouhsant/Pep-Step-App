import { ALCOHOL_WARNING, isAlcoholFood } from '../data/alcohol.js';
import { esc } from '../utils.js';

export function renderAlcoholTag(food) {
  if (!isAlcoholFood(food)) return '';
  return '<span class="alcohol-tag">Alcohol</span>';
}

export function renderAlcoholWarning(food) {
  if (!isAlcoholFood(food)) return '';
  return `
    <aside class="alcohol-warn" data-alcohol-warning role="note">
      <strong>Warning</strong>
      <p>${esc(ALCOHOL_WARNING)}</p>
    </aside>`;
}

export function resolvedHasAlcohol(resolved) {
  return (resolved?.foods || []).some((food) => food?.include && isAlcoholFood(food.match));
}
