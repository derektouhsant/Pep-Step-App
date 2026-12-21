/** Micronutrient catalog used by the diary report, DRI targets, and food data. */

export const MICRO_KEYS = [
  'fiber',
  'vitA',
  'b1',
  'b2',
  'b3',
  'b5',
  'b6',
  'b12',
  'folate',
  'vitC',
  'vitD',
  'vitE',
  'vitK',
  'calcium',
  'iron',
  'magnesium',
  'phosphorus',
  'potassium',
  'sodium',
  'zinc',
  'copper',
  'selenium',
  'omega3',
  'omega6',
];

export const NUTRIENTS = [
  { id: 'fiber', name: 'Fiber', short: 'Fiber', unit: 'g', category: 'general', digits: 1 },
  { id: 'vitA', name: 'Vitamin A', short: 'Vit A', unit: 'µg', category: 'vitamins', digits: 0 },
  { id: 'b1', name: 'Thiamine (B1)', short: 'B1', unit: 'mg', category: 'vitamins', digits: 2 },
  { id: 'b2', name: 'Riboflavin (B2)', short: 'B2', unit: 'mg', category: 'vitamins', digits: 2 },
  { id: 'b3', name: 'Niacin (B3)', short: 'B3', unit: 'mg', category: 'vitamins', digits: 1 },
  { id: 'b5', name: 'Pantothenic acid (B5)', short: 'B5', unit: 'mg', category: 'vitamins', digits: 1 },
  { id: 'b6', name: 'Vitamin B6', short: 'B6', unit: 'mg', category: 'vitamins', digits: 2 },
  { id: 'b12', name: 'Vitamin B12', short: 'B12', unit: 'µg', category: 'vitamins', digits: 2 },
  { id: 'folate', name: 'Folate (B9)', short: 'Folate', unit: 'µg', category: 'vitamins', digits: 0 },
  { id: 'vitC', name: 'Vitamin C', short: 'Vit C', unit: 'mg', category: 'vitamins', digits: 1 },
  { id: 'vitD', name: 'Vitamin D', short: 'Vit D', unit: 'µg', category: 'vitamins', digits: 1 },
  { id: 'vitE', name: 'Vitamin E', short: 'Vit E', unit: 'mg', category: 'vitamins', digits: 1 },
  { id: 'vitK', name: 'Vitamin K', short: 'Vit K', unit: 'µg', category: 'vitamins', digits: 1 },
  { id: 'calcium', name: 'Calcium', short: 'Calcium', unit: 'mg', category: 'minerals', digits: 0 },
  { id: 'iron', name: 'Iron', short: 'Iron', unit: 'mg', category: 'minerals', digits: 1 },
  { id: 'magnesium', name: 'Magnesium', short: 'Magnesium', unit: 'mg', category: 'minerals', digits: 0 },
  { id: 'phosphorus', name: 'Phosphorus', short: 'Phosphorus', unit: 'mg', category: 'minerals', digits: 0 },
  { id: 'potassium', name: 'Potassium', short: 'Potassium', unit: 'mg', category: 'minerals', digits: 0 },
  { id: 'sodium', name: 'Sodium', short: 'Sodium', unit: 'mg', category: 'minerals', digits: 0 },
  { id: 'zinc', name: 'Zinc', short: 'Zinc', unit: 'mg', category: 'minerals', digits: 1 },
  { id: 'copper', name: 'Copper', short: 'Copper', unit: 'mg', category: 'minerals', digits: 2 },
  { id: 'selenium', name: 'Selenium', short: 'Selenium', unit: 'µg', category: 'minerals', digits: 1 },
  { id: 'omega3', name: 'Omega-3', short: 'Omega-3', unit: 'g', category: 'fatty', digits: 2 },
  { id: 'omega6', name: 'Omega-6', short: 'Omega-6', unit: 'g', category: 'fatty', digits: 2 },
];

export const NUTRIENT_BY_ID = Object.fromEntries(NUTRIENTS.map((item) => [item.id, item]));

export const CATEGORIES = [
  { id: 'general', name: 'General' },
  { id: 'vitamins', name: 'Vitamins' },
  { id: 'minerals', name: 'Minerals' },
  { id: 'fatty', name: 'Fatty acids' },
];

export const SCORE_GROUPS = [
  { id: 'all', name: 'All targets', keys: MICRO_KEYS },
  { id: 'vitamins', name: 'Vitamins', keys: NUTRIENTS.filter((n) => n.category === 'vitamins').map((n) => n.id) },
  { id: 'minerals', name: 'Minerals', keys: NUTRIENTS.filter((n) => n.category === 'minerals').map((n) => n.id) },
  { id: 'electrolytes', name: 'Electrolytes', keys: ['sodium', 'potassium', 'magnesium', 'calcium'] },
];

export const DEFAULT_HIGHLIGHTED = ['fiber', 'vitD', 'magnesium', 'potassium', 'iron', 'calcium', 'vitC', 'zinc'];

export const BALANCE_RATIOS = [
  {
    id: 'k-na',
    label: 'Potassium : Sodium',
    num: 'potassium',
    den: 'sodium',
    min: 2,
    max: 10,
    scale: 12,
  },
  {
    id: 'ca-mg',
    label: 'Calcium : Magnesium',
    num: 'calcium',
    den: 'magnesium',
    min: 1.7,
    max: 2.8,
    scale: 6,
  },
  {
    id: 'zn-cu',
    label: 'Zinc : Copper',
    num: 'zinc',
    den: 'copper',
    min: 8,
    max: 15,
    scale: 20,
  },
  {
    id: 'n6-n3',
    label: 'Omega-6 : Omega-3',
    num: 'omega6',
    den: 'omega3',
    min: 1,
    max: 4,
    scale: 12,
  },
];

export function emptyMicros() {
  const out = {};
  for (const key of MICRO_KEYS) out[key] = 0;
  return out;
}

export function nutrientById(id) {
  return NUTRIENT_BY_ID[id] || null;
}

export function formatNutrientAmount(id, value) {
  const nutrient = nutrientById(id);
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  const digits = nutrient?.digits ?? 1;
  if (digits === 0) return String(Math.round(n));
  const factor = 10 ** digits;
  const rounded = Math.round(n * factor) / factor;
  return String(rounded);
}
