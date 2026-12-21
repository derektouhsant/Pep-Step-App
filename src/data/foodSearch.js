import { isAlcoholFood } from './alcohol.js';

/** Shared food-search ranking. Custom "My item" foods sort ahead of the catalog. */

export const FOOD_DATA_CREDIT = 'Food data from USDA FoodData Central and Open Food Facts (ODbL).';

/** Collapse a repeated gram suffix and long float noise in a serving label. */
export function tidyServingLabel(label) {
  let text = String(label || '')
    .replace(/\s+/g, ' ')
    .trim();
  text = text.replace(/(\d+\.\d+)(?=\s*g\b)/gi, (num) => {
    const n = Math.round(Number(num) * 10) / 10;
    return String(n).replace(/\.0$/, '');
  });
  text = text.replace(/\s*\((\d+(?:\.\d+)?) g\)\s*\(\1 g\)/gi, ' ($1 g)');
  return text;
}

export const USDA_CREDIT = 'USDA FoodData Central';
export const OFF_CREDIT = 'Open Food Facts (ODbL)';

const RESULT_LIMIT = 40;

export function foodSearchText(food) {
  return `${food?.brand || ''} ${food?.name || ''}`
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function queryTokens(query) {
  return String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);
}

/** Lower is better. Null means the food does not match. */
export function foodMatchRank(food, query) {
  const q = String(query || '').trim().toLowerCase();
  const name = String(food?.name || '').toLowerCase();
  const brand = String(food?.brand || '').toLowerCase();
  const text = food?.searchText || foodSearchText(food);
  if (!name && !brand) return null;
  const custom = food?.custom ? -1000 : 0;
  if (!q) return custom;
  if (name === q || text === q) return custom;
  if (name.startsWith(q) || (brand && (brand === q || brand.startsWith(q)))) return custom + 10;
  if (name.includes(q) || (brand && brand.includes(q))) return custom + 30;
  const tokens = queryTokens(q);
  if (tokens.length > 1 && tokens.every((token) => text.includes(token))) return custom + 50;
  return null;
}

export function rankLocalFoods(foods, query) {
  const q = String(query || '').trim();
  if (!q) return (foods || []).filter((food) => food?.name);
  const scored = [];
  (foods || []).forEach((food, index) => {
    const rank = foodMatchRank(food, q);
    if (rank == null) return;
    scored.push({ food, rank, index, name: String(food.name || '') });
  });
  scored.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.index - b.index);
  return scored.map((item) => item.food);
}

function dedupeFoods(list) {
  const seen = new Set();
  const out = [];
  for (const food of list) {
    if (!food?.id || seen.has(food.id)) continue;
    seen.add(food.id);
    out.push(food);
  }
  return out;
}

/**
 * Custom foods stay first. A ready catalog response replaces the bundled list.
 * Until that response arrives (or if it fails), bundled common foods fill the list.
 */
export function mergeFoodResults({
  customFoods = [],
  bundled = [],
  remote = [],
  query = '',
  remoteStatus = 'idle',
} = {}) {
  const q = String(query || '').trim();
  const mine = rankLocalFoods(customFoods, q);
  if (!q) {
    return {
      foods: dedupeFoods([...mine, ...(bundled || [])]).slice(0, RESULT_LIMIT),
      source: 'browse',
    };
  }
  const local = rankLocalFoods(bundled, q);
  if (remoteStatus === 'ready' && (remote || []).length) {
    return {
      foods: dedupeFoods([...mine, ...remote]).slice(0, RESULT_LIMIT),
      source: 'remote',
    };
  }
  return {
    foods: dedupeFoods([...mine, ...local]).slice(0, RESULT_LIMIT),
    source: remoteStatus === 'error' ? 'error' : 'bundled',
  };
}

export function portionsOf(food) {
  const list = Array.isArray(food?.portions) ? food.portions.filter((item) => item && item.label) : [];
  if (list.length) return list;
  return [
    {
      label: food?.serving || '1 serving',
      grams: food?.grams ?? null,
      calories: Number(food?.calories) || 0,
      protein: Number(food?.protein) || 0,
      carbs: Number(food?.carbs) || 0,
      fat: Number(food?.fat) || 0,
      fiber: food?.fiber ?? null,
      sugar: food?.sugar ?? null,
    },
  ];
}

export function foodWithPortion(food, index = 0) {
  const portions = portionsOf(food);
  const safe = Math.min(Math.max(Number(index) || 0, 0), portions.length - 1);
  const portion = portions[safe];
  return {
    ...food,
    serving: portion.label || food.serving || '1 serving',
    grams: portion.grams == null || portion.grams === '' ? null : Number(portion.grams),
    calories: Number(portion.calories) || 0,
    protein: Number(portion.protein) || 0,
    carbs: Number(portion.carbs) || 0,
    fat: Number(portion.fat) || 0,
    fiber: portion.fiber == null || portion.fiber === '' ? null : Number(portion.fiber),
    sugar: portion.sugar == null || portion.sugar === '' ? null : Number(portion.sugar),
    portionIndex: safe,
    portions,
  };
}

export function loggedFoodName(food) {
  const name = String(food?.name || '').trim();
  const brand = String(food?.brand || '').trim();
  if (!brand) return name;
  if (name.toLowerCase().includes(brand.toLowerCase())) return name;
  return `${brand} ${name}`;
}

export function foodSourceLabel(food) {
  if (!food || food.custom) return '';
  if (food.source === 'off') return OFF_CREDIT;
  if (food.source === 'usda') return USDA_CREDIT;
  return '';
}

export function foodFromCatalogRow(row) {
  if (!row || !row.id || !row.name) return null;
  let portions = row.servings;
  if (typeof portions === 'string') {
    try {
      portions = JSON.parse(portions);
    } catch {
      portions = [];
    }
  }
  if (!Array.isArray(portions)) portions = [];
  portions = portions.map((portion) =>
    portion && portion.label ? { ...portion, label: tidyServingLabel(portion.label) } : portion
  );
  return foodWithPortion(
    {
      id: String(row.id),
      name: String(row.name),
      brand: row.brand ? String(row.brand) : '',
      serving: tidyServingLabel(row.serving || '100 g'),
      grams: row.grams == null || row.grams === '' ? null : Number(row.grams),
      calories: Number(row.calories) || 0,
      protein: Number(row.protein) || 0,
      carbs: Number(row.carbs) || 0,
      fat: Number(row.fat) || 0,
      fiber: row.fiber == null || row.fiber === '' ? null : Number(row.fiber),
      sugar: row.sugar == null || row.sugar === '' ? null : Number(row.sugar),
      custom: false,
      source: row.source === 'off' ? 'off' : 'usda',
      barcode: String(row.barcode || '').replace(/\D/g, ''),
      portions,
      searchText: row.search_text || foodSearchText(row),
      alcohol: isAlcoholFood({ name: row.name, brand: row.brand }),
    },
    0
  );
}

/** Same token rule the database search uses, for the local preview server and tests. */
export function catalogMatchScore(food, query) {
  const text = String(food?.searchText || foodSearchText(food));
  const tokens = queryTokens(query);
  if (!tokens.length || !tokens.every((token) => text.includes(token))) return null;
  const q = String(query || '').trim().toLowerCase();
  const name = String(food?.name || '').toLowerCase();
  let score = name === q ? -30 : text.startsWith(q) ? 0 : text.includes(q) ? 20 : 40;
  score += Math.min(text.length, 240) / 1000;
  return score;
}

export function rankCatalogFoods(foods, query, limit = 30) {
  const scored = [];
  for (const food of foods || []) {
    let score = catalogMatchScore(food, query);
    if (score == null) continue;
    if (food.serving && food.serving !== '100 g') score -= 0.05;
    scored.push({ food, score, name: String(food.name || '') });
  }
  scored.sort((a, b) => a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  const seen = new Set();
  const out = [];
  for (const item of scored) {
    const key = `${String(item.food.brand || '').toLowerCase()}|${item.name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item.food);
    if (out.length >= limit) break;
  }
  return out;
}
