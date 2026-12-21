import { FOODS, findFood } from './data/foods.js';
import { driTargets, profileFromState, resolveAllTargets } from './data/dri.js';
import {
  BALANCE_RATIOS,
  DEFAULT_HIGHLIGHTED,
  MICRO_KEYS,
  NUTRIENTS,
  SCORE_GROUPS,
  emptyMicros,
  formatNutrientAmount,
  nutrientById,
} from './data/nutrients.js';

const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
const FOOD_BY_NAME = new Map(FOODS.map((food) => [String(food.name || '').trim().toLowerCase(), food]));

export { DEFAULT_HIGHLIGHTED, MICRO_KEYS, NUTRIENTS, BALANCE_RATIOS };

export function defaultMicroPrefs() {
  return {
    highlighted: [...DEFAULT_HIGHLIGHTED],
    targets: {},
    updatedAt: 0,
  };
}

export function normalizeMicroPrefs(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const highlighted = [];
  const seen = new Set();
  for (const id of source.highlighted || DEFAULT_HIGHLIGHTED) {
    if (!MICRO_KEYS.includes(id) || seen.has(id)) continue;
    seen.add(id);
    highlighted.push(id);
  }
  const targets = {};
  const rawTargets = source.targets && typeof source.targets === 'object' ? source.targets : {};
  for (const key of MICRO_KEYS) {
    const row = rawTargets[key];
    if (!row || row.custom !== true) continue;
    const min = Number(row.min);
    const max = row.max == null || row.max === '' ? null : Number(row.max);
    targets[key] = {
      custom: true,
      min: Number.isFinite(min) && min >= 0 ? min : 0,
      max: max == null ? null : Number.isFinite(max) && max >= 0 ? max : null,
    };
  }
  return {
    highlighted: highlighted.length ? highlighted.slice(0, 8) : [...DEFAULT_HIGHLIGHTED],
    targets,
    updatedAt: Number(source.updatedAt) || 0,
  };
}

export function mergeMicroPrefs(local, cloud) {
  const a = normalizeMicroPrefs(local);
  const b = normalizeMicroPrefs(cloud);
  return (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
}

function numberOrZero(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function normalizeMicros(raw) {
  const micros = emptyMicros();
  if (!raw || typeof raw !== 'object') return micros;
  for (const key of MICRO_KEYS) micros[key] = numberOrZero(raw[key]);
  return micros;
}

export function bundledFoodForItem(item) {
  if (!item) return null;
  if (item.foodId) {
    const byId = findFood(item.foodId);
    if (byId) return byId;
  }
  const name = String(item.name || '')
    .trim()
    .toLowerCase();
  return name ? FOOD_BY_NAME.get(name) || null : null;
}

/** Resolve micronutrients for a logged item. Missing fields become 0. */
export function resolveItemMicros(item) {
  const micros = emptyMicros();
  if (!item) return micros;
  if (item.micros && typeof item.micros === 'object') {
    Object.assign(micros, normalizeMicros(item.micros));
  } else {
    const bundled = bundledFoodForItem(item);
    if (bundled?.micros) Object.assign(micros, normalizeMicros(bundled.micros));
  }
  if (!micros.fiber && numberOrZero(item.fiber)) micros.fiber = numberOrZero(item.fiber);
  return micros;
}

export function scaleMicros(micros, servings) {
  const count = Number(servings);
  const factor = Number.isFinite(count) && count > 0 ? count : 0;
  const out = emptyMicros();
  for (const key of MICRO_KEYS) out[key] = numberOrZero(micros?.[key]) * factor;
  return out;
}

export function addMicros(target, extra) {
  for (const key of MICRO_KEYS) target[key] += numberOrZero(extra?.[key]);
  return target;
}

export function dayMicroTotals(day) {
  const totals = emptyMicros();
  for (const meal of MEALS) {
    for (const item of day?.meals?.[meal] || []) {
      addMicros(totals, scaleMicros(resolveItemMicros(item), item.servings));
    }
  }
  return totals;
}

export function nutrientStatus(consumed, target) {
  const value = numberOrZero(consumed);
  const min = Number(target?.min) || 0;
  const max = target?.max == null ? null : Number(target.max);
  if (max != null && Number.isFinite(max) && value > max) return 'over';
  if (min > 0 && value >= min) return 'met';
  return 'under';
}

export function nutrientPercent(consumed, target) {
  const min = Number(target?.min) || 0;
  if (!(min > 0)) return 0;
  return (numberOrZero(consumed) / min) * 100;
}

export function categoryScore(totals, targets, keys) {
  if (!keys?.length) return 0;
  let sum = 0;
  for (const key of keys) {
    const pct = nutrientPercent(totals?.[key], targets?.[key]);
    sum += Math.max(0, Math.min(100, pct));
  }
  return Math.round(sum / keys.length);
}

export function scoreSummary(totals, targets) {
  return SCORE_GROUPS.map((group) => ({
    ...group,
    score: categoryScore(totals, targets, group.keys),
  }));
}

export function topSources(day, nutrientId, targetMin) {
  const rows = [];
  for (const meal of MEALS) {
    for (const item of day?.meals?.[meal] || []) {
      const amount = scaleMicros(resolveItemMicros(item), item.servings)[nutrientId] || 0;
      if (!(amount > 0)) continue;
      const pct = targetMin > 0 ? (amount / targetMin) * 100 : 0;
      rows.push({
        id: item.id,
        name: item.name,
        meal,
        amount,
        pct,
      });
    }
  }
  rows.sort((a, b) => b.amount - a.amount || String(a.name).localeCompare(String(b.name)));
  return rows;
}

export function ratioValue(numerator, denominator) {
  const num = Number(numerator);
  const den = Number(denominator);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num < 0) {
    return { ok: false, value: null, label: 'Log foods to calculate' };
  }
  if (num === 0 && den === 0) {
    return { ok: false, value: null, label: 'Log foods to calculate' };
  }
  const value = num / den;
  if (!Number.isFinite(value)) {
    return { ok: false, value: null, label: 'Log foods to calculate' };
  }
  return { ok: true, value, label: value >= 10 ? value.toFixed(1) : value.toFixed(2) };
}

export function balanceGauges(totals) {
  return BALANCE_RATIOS.map((ratio) => {
    const result = ratioValue(totals?.[ratio.num], totals?.[ratio.den]);
    const value = result.ok ? result.value : null;
    let zone = 'empty';
    if (result.ok) {
      if (value >= ratio.min && value <= ratio.max) zone = 'optimal';
      else zone = 'off';
    }
    const clamped = result.ok ? Math.max(0, Math.min(ratio.scale, value)) : 0;
    const angle = result.ok ? -90 + (clamped / ratio.scale) * 180 : 0;
    return {
      ...ratio,
      ok: result.ok,
      value,
      display: result.ok ? result.label : '—',
      emptyLabel: result.label,
      zone,
      angle,
      needle: result.ok,
    };
  });
}

export function dayMicroReport(day, state) {
  const prefs = normalizeMicroPrefs(state?.microPrefs);
  const profile = profileFromState(state);
  const targets = resolveAllTargets(profile, prefs.targets);
  const totals = dayMicroTotals(day);
  const nutrients = NUTRIENTS.map((nutrient) => {
    const consumed = totals[nutrient.id] || 0;
    const target = targets[nutrient.id];
    return {
      ...nutrient,
      consumed,
      target,
      pct: nutrientPercent(consumed, target),
      status: nutrientStatus(consumed, target),
      display: formatNutrientAmount(nutrient.id, consumed),
    };
  });
  return {
    prefs,
    profile,
    dri: driTargets(profile),
    targets,
    totals,
    nutrients,
    scores: scoreSummary(totals, targets),
    highlighted: prefs.highlighted.map((id) => nutrients.find((row) => row.id === id)).filter(Boolean),
    gauges: balanceGauges(totals),
  };
}

export function nutrientDetail(day, state, nutrientId) {
  const report = dayMicroReport(day, state);
  const nutrient = report.nutrients.find((row) => row.id === nutrientId) || report.nutrients[0];
  return {
    ...report,
    nutrient,
    sources: topSources(day, nutrient.id, nutrient.target.min),
  };
}

export function rangeBarModel(consumed, target) {
  const min = Number(target?.min) || 0;
  const max = target?.max == null ? null : Number(target.max);
  const value = numberOrZero(consumed);
  const ceiling = max && max > min ? max * 1.15 : Math.max(min * 1.6, value, min, 1);
  const pct = (n) => Math.max(0, Math.min(100, (n / ceiling) * 100));
  return {
    ceiling,
    consumedPct: pct(value),
    minPct: pct(min),
    maxPct: max ? pct(max) : null,
  };
}

export function toggleHighlighted(prefs, id) {
  const next = normalizeMicroPrefs(prefs);
  if (!MICRO_KEYS.includes(id)) return next;
  if (next.highlighted.includes(id)) {
    if (next.highlighted.length <= 4) return next;
    next.highlighted = next.highlighted.filter((key) => key !== id);
  } else if (next.highlighted.length < 8) {
    next.highlighted = [...next.highlighted, id];
  }
  next.updatedAt = Date.now();
  return next;
}

export function setCustomTarget(prefs, id, { custom, min, max }) {
  const next = normalizeMicroPrefs(prefs);
  if (!MICRO_KEYS.includes(id)) return next;
  if (!custom) {
    delete next.targets[id];
  } else {
    const minN = Number(min);
    const maxN = max == null || max === '' ? null : Number(max);
    next.targets[id] = {
      custom: true,
      min: Number.isFinite(minN) && minN >= 0 ? minN : 0,
      max: maxN == null ? null : Number.isFinite(maxN) && maxN >= 0 ? maxN : null,
    };
  }
  next.updatedAt = Date.now();
  return next;
}

export function nutrientLabel(id) {
  return nutrientById(id)?.name || id;
}
