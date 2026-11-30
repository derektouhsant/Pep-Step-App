/** Cleaning rules shared by the USDA and Open Food Facts importers. */
import { tidyServingLabel } from '../../src/data/foodSearch.js';

export const ENERGY_KCAL = 1008;
export const ENERGY_GENERAL = 2047;
export const ENERGY_SPECIFIC = 2048;
export const PROTEIN = 1003;
export const FAT = 1004;
export const CARBS = 1005;
export const FIBER = 1079;
export const SUGAR = 2000;
export const SUGAR_ALT = 1063;

export const NUTRIENT_IDS = new Set([
  ENERGY_KCAL,
  ENERGY_GENERAL,
  ENERGY_SPECIFIC,
  PROTEIN,
  FAT,
  CARBS,
  FIBER,
  SUGAR,
  SUGAR_ALT,
]);

export function round1(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10) / 10;
}

export function cleanText(value, max = 180) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function normalizeFoodKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseNumber(value) {
  if (value == null) return null;
  const raw = String(value).trim().replace(',', '.');
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Per 100 g. Missing calories or macros are rejected. Zero is allowed. */
export function per100Complete(food) {
  const calories = food?.calories;
  const protein = food?.protein;
  const carbs = food?.carbs;
  const fat = food?.fat;
  if (calories == null || protein == null || carbs == null || fat == null) return false;
  if (![calories, protein, carbs, fat].every((n) => Number.isFinite(n))) return false;
  if (calories < 0 || calories > 950) return false;
  if (protein < 0 || carbs < 0 || fat < 0) return false;
  if (protein > 100 || carbs > 100 || fat > 100) return false;
  if (protein + carbs + fat > 105) return false;
  // Calories cannot be far below the protein, carb, and fat. Higher calories
  // are allowed (alcohol and rounding). This drops empty or broken rows.
  const atwater = protein * 4 + carbs * 4 + fat * 9;
  if (atwater >= 20 && calories < atwater * 0.45) return false;
  return true;
}

export function optionalMacro(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n;
}

const NUTRIENT_NUMBER = new Map([
  [208, ENERGY_KCAL],
  [203, PROTEIN],
  [204, FAT],
  [205, CARBS],
  [291, FIBER],
  [269, SUGAR],
  [957, ENERGY_GENERAL],
  [958, ENERGY_SPECIFIC],
]);

/** FDC id, or the older nutrient number used by some FNDDS files. */
export function resolveNutrientId(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (NUTRIENT_IDS.has(n)) return n;
  return NUTRIENT_NUMBER.get(n) ?? null;
}

export function pickEnergy(amounts) {
  const kcal = amounts.get(ENERGY_KCAL);
  if (kcal != null) return kcal;
  const specific = amounts.get(ENERGY_SPECIFIC);
  if (specific != null) return specific;
  const general = amounts.get(ENERGY_GENERAL);
  if (general != null) return general;
  return null;
}

export function pickSugar(amounts) {
  const total = amounts.get(SUGAR);
  if (total != null) return total;
  return amounts.get(SUGAR_ALT) ?? null;
}

export function scalePer100g(per100, grams) {
  const g = Number(grams);
  if (!Number.isFinite(g) || g <= 0 || g > 2000) return null;
  const factor = g / 100;
  return {
    grams: round1(g),
    calories: round1((per100.calories || 0) * factor),
    protein: round1((per100.protein || 0) * factor),
    carbs: round1((per100.carbs || 0) * factor),
    fat: round1((per100.fat || 0) * factor),
    fiber: per100.fiber == null ? null : round1(per100.fiber * factor),
    sugar: per100.sugar == null ? null : round1(per100.sugar * factor),
  };
}

export function portionLabel({ amount, unitName, description, modifier, grams }) {
  const desc = cleanText(description, 80);
  const mod = cleanText(modifier, 40);
  const unit = cleanText(unitName, 40);
  const amtNum = parseNumber(amount);
  const amt = amtNum != null && amtNum > 0 ? String(round1(amtNum)).replace(/\.0$/, '') : '';
  const unitOk = unit && !/^undetermined$/i.test(unit);
  let label = '';
  if (desc) label = desc;
  else if (amt && unitOk) label = `${amt} ${unit}`;
  else if (mod && !/^\d+$/.test(mod)) label = amt && !mod.toLowerCase().startsWith(amt) ? `${amt} ${mod}` : mod;
  else if (amt) label = amt;
  label = cleanText(label, 80);
  const g = Number(grams);
  if (!label) label = Number.isFinite(g) && g > 0 ? `${String(round1(g)).replace(/\.0$/, '')} g` : '1 serving';
  if (Number.isFinite(g) && g > 0 && !/\d(?:\.\d+)?\s*g\b/i.test(label)) {
    label = `${label} (${String(round1(g)).replace(/\.0$/, '')} g)`;
  }
  return tidyServingLabel(cleanText(label, 80)).slice(0, 80);
}

export function buildServings(per100, rawPortions) {
  const servings = [];
  const seen = new Set();
  for (const raw of rawPortions || []) {
    const scaled = scalePer100g(per100, raw.grams);
    if (!scaled) continue;
    const label = portionLabel({ ...raw, grams: scaled.grams });
    const key = `${normalizeFoodKey(label)}|${scaled.grams}`;
    if (seen.has(key) || label.length > 72) continue;
    seen.add(key);
    servings.push({ label, ...scaled });
    if (servings.length >= 5) break;
  }
  const hundred = scalePer100g(per100, 100);
  const hasHundred = servings.some((item) => Math.abs(item.grams - 100) < 0.6);
  if (hundred && !hasHundred) {
    servings.push({ label: '100 g', ...hundred });
  }
  if (!servings.length && hundred) servings.push({ label: '100 g', ...hundred });
  return servings.slice(0, 6);
}

export function isUsProduct(countriesTags, countriesEn = '') {
  const tags = String(countriesTags || '')
    .toLowerCase()
    .split(',')
    .map((part) => part.trim());
  if (tags.includes('en:united-states')) return true;
  const names = String(countriesEn || '')
    .toLowerCase()
    .split(',')
    .map((part) => part.trim());
  return names.includes('united states');
}

export function offServingGrams(servingSize, servingQuantity) {
  const size = String(servingSize || '');
  const fromText = size.match(/(\d+(?:[.,]\d+)?)\s*g\b/i);
  if (fromText) {
    const n = parseNumber(fromText[1]);
    if (n != null && n > 0 && n <= 2000) return n;
  }
  if (/\bml\b/i.test(size) && !/\bg\b/i.test(size)) return null;
  const qty = parseNumber(servingQuantity);
  if (qty != null && qty > 0 && qty <= 2000) return qty;
  return null;
}

export function genericDedupeKey(name) {
  const key = normalizeFoodKey(name);
  return key ? `g:${key}` : '';
}

export function brandedDedupeKey({ barcode, brand, name }) {
  const code = String(barcode || '').replace(/\D/g, '');
  if (code.length >= 8 && code.length <= 14) return `b:${code}`;
  const key = normalizeFoodKey(`${brand || ''} ${name || ''}`);
  return key ? `b:${key}` : '';
}

export function csvEscape(value) {
  if (value == null) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function csvLine(values) {
  return `${values.map(csvEscape).join(',')}\n`;
}

export function isUsMarket(value) {
  const text = String(value || '').trim().toLowerCase();
  return text === 'united states' || text === 'us' || text === 'usa';
}

export function usableName(value) {
  const name = cleanText(value, 180);
  if (name.length < 2 || name.length > 180) return '';
  if (!/[a-z]/i.test(name)) return '';
  return name;
}
