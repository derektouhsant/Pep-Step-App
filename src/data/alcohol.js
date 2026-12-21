import { FOODS } from './foods.js';

export const ALCOHOL_WARNING =
  'Liquor is bad for building muscle. Alcohol suppresses muscle protein synthesis, slows post-workout recovery, and disrupts the deep sleep muscle growth needs.';

const ALCOHOL_NAMES = new Set(
  FOODS.filter((food) => food.alcohol).map((food) => String(food.name || '').trim().toLowerCase())
);

/** True only for tagged liquor items, or a catalog/logged name that matches one of those items. */
export function isAlcoholFood(food) {
  if (!food) return false;
  if (food.alcohol === true) return true;
  if (food.custom) return false;
  const name = String(food.name || '')
    .trim()
    .toLowerCase();
  return Boolean(name) && ALCOHOL_NAMES.has(name);
}
