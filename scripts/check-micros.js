import { FOODS, findFood } from '../src/data/foods.js';
import { FOOD_MICROS, hasFoodMicros } from '../src/data/foodMicros.js';
import { MICRO_KEYS } from '../src/data/nutrients.js';
import { driForNutrient, driTargets, profileFromState, resolveNutrientTarget } from '../src/data/dri.js';
import {
  balanceGauges,
  dayMicroReport,
  dayMicroTotals,
  defaultMicroPrefs,
  mergeMicroPrefs,
  normalizeMicroPrefs,
  nutrientStatus,
  ratioValue,
  resolveItemMicros,
  topSources,
} from '../src/micros.js';
import { mergeStates } from '../src/cloud/merge.js';
import { defaultState } from '../src/storage.js';
import { diaryItemFromFood } from '../src/ai/resolve.js';
import { isAlcoholFood } from '../src/data/alcohol.js';
import { ALCOHOL_WARNING } from '../src/data/alcohol.js';
import { renderDiary } from '../src/views/diary.js';
import { renderMicroReport, renderNutrientSheet } from '../src/views/microReport.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

for (const food of FOODS) {
  assert(hasFoodMicros(food.id), `${food.name} is missing micronutrient data`);
  assert(food.micros && MICRO_KEYS.every((key) => Number.isFinite(food.micros[key])), `${food.name} micros are malformed`);
  for (const key of MICRO_KEYS) {
    assert(food.micros[key] >= 0, `${food.name} has a negative ${key}`);
  }
}

assert(Object.keys(FOOD_MICROS).length === FOODS.length, 'micronutrient table should cover every bundled food');

const egg = findFood('egg-large');
assert(egg.micros.vitD === 1 && egg.micros.b12 === 0.45 && egg.micros.selenium === 15.4, 'large egg USDA values drifted');
assert(findFood('banana').micros.potassium === 422, 'banana potassium should match a medium USDA serving');
assert(findFood('spinach-raw').micros.vitK === 290, 'raw spinach vitamin K should match 2 cups');
assert(findFood('salmon-cooked').micros.omega3 > 2, 'cooked salmon should be a strong omega-3 source');
assert(findFood('avocado').micros.fiber === 6.7, 'half avocado fiber should match USDA');

const vodka = findFood('vodka');
assert(vodka.alcohol && isAlcoholFood(vodka), 'vodka should keep the alcohol flag');
assert(MICRO_KEYS.every((key) => vodka.micros[key] === 0), 'straight vodka should have zero micronutrients');
assert(ALCOHOL_WARNING.includes('muscle protein synthesis'), 'liquor warning copy must stay intact');
assert(findFood('margarita').micros.vitC > 0, 'margarita should keep mixer vitamin C');

const loggedEgg = diaryItemFromFood(egg, 2, 'e1');
assert(loggedEgg.foodId === 'egg-large' && loggedEgg.fiber === 0, 'logging a bundled egg should keep the food id');
const eggMicros = resolveItemMicros(loggedEgg);
assert(eggMicros.vitD === 1, 'diary items resolve bundled micros by food id');

const legacy = { id: 'old', name: 'Banana', servings: 1, calories: 105, carbs: 27, protein: 1.3, fat: 0.4 };
assert(resolveItemMicros(legacy).potassium === 422, 'legacy diary rows without foodId still resolve by name');

const custom = { id: 'c1', name: 'Homemade chili', servings: 1, calories: 300, custom: true };
assert(MICRO_KEYS.every((key) => resolveItemMicros(custom)[key] === 0), 'custom foods without micros count as zero');

const catalog = { id: 'usda:1', foodId: 'usda:1', name: 'Unknown catalog bar', servings: 1, fiber: 4 };
assert(resolveItemMicros(catalog).fiber === 4, 'catalog fiber still counts when other micros are missing');
assert(resolveItemMicros(catalog).vitC === 0, 'missing catalog micros stay zero');

const day = {
  meals: {
    breakfast: [
      { ...diaryItemFromFood(findFood('egg-large'), 2, 'a'), servings: 2 },
      { ...diaryItemFromFood(findFood('spinach-raw'), 1, 'b'), servings: 1 },
    ],
    lunch: [{ ...diaryItemFromFood(findFood('salmon-cooked'), 1, 'c'), servings: 1 }],
    dinner: [{ ...diaryItemFromFood(findFood('avocado'), 1, 'd'), servings: 1 }],
    snacks: [
      { ...diaryItemFromFood(findFood('banana'), 1, 'e'), servings: 1 },
      { id: 'legacy-custom', name: 'Office trail mix', servings: 1, calories: 200 },
    ],
  },
  water: 0,
};

const totals = dayMicroTotals(day);
assert(Math.abs(totals.vitD - (2 + 14.8)) < 0.001, `vitamin D summation failed: ${totals.vitD}`);
assert(totals.potassium > 400 + 300, 'potassium should include banana, spinach, salmon, and avocado');
assert(totals.vitC > 10, 'vitamin C should include spinach, avocado, and banana');

const male = driTargets({ sex: 'male', age: 30 });
const female = driTargets({ sex: 'female', age: 30 });
assert(male.vitC.min === 90 && female.vitC.min === 75, 'vitamin C RDA should follow sex');
assert(male.vitC.max === 2000 && male.sodium.max === 2300, 'upper limits should include vitamin C and sodium');
assert(female.iron.min === 18 && driForNutrient('iron', { sex: 'female', age: 55 }).min === 8, 'iron RDA should follow sex and age');
assert(driForNutrient('calcium', { sex: 'female', age: 52 }).min === 1200, 'calcium rises for older women');
assert(profileFromState({}).sex === 'male', 'unset profiles use the adult male default');
assert(profileFromState({ onboarding: { answers: { sex: 'female', age: 41 } } }).age === 41, 'profile age should come from onboarding');

const customTarget = resolveNutrientTarget('vitC', { sex: 'female', age: 30 }, { vitC: { custom: true, min: 120, max: 1500 } });
assert(customTarget.custom && customTarget.min === 120 && customTarget.max === 1500, 'custom min/max should override DRIs');

assert(nutrientStatus(40, { min: 90, max: 2000 }) === 'under', 'below the daily target stays under');
assert(nutrientStatus(120, { min: 90, max: 2000 }) === 'met', 'meeting the daily target is met');
assert(nutrientStatus(2400, { min: 90, max: 2000 }) === 'over', 'passing the max threshold is over');

const sources = topSources(day, 'vitC', 90);
assert(sources[0].name === 'Spinach, raw', `top vitamin C source should be spinach, got ${sources[0]?.name}`);
assert(sources[0].amount > sources[1].amount, 'top sources should sort highest first');
assert(sources.every((row) => row.amount > 0), 'zero-contribution foods stay off the source list');

const emptyRatio = ratioValue(0, 0);
assert(!emptyRatio.ok && emptyRatio.label.includes('Log foods'), 'zero ratios should not become NaN');
assert(!ratioValue(10, 0).ok, 'a missing denominator should not become Infinity');
const gaugesEmpty = balanceGauges(dayMicroTotals({ meals: { breakfast: [], lunch: [], dinner: [], snacks: [] } }));
assert(gaugesEmpty.every((gauge) => !gauge.ok && gauge.needle === false), 'empty days keep neutral gauges');
const gauges = balanceGauges(totals);
assert(gauges.length === 4, 'four balance gauges should render');
assert(gauges.every((gauge) => gauge.ok && Number.isFinite(gauge.value)), 'logged meals should produce finite ratios');

const prefs = normalizeMicroPrefs({ highlighted: ['fiber', 'vitD', 'nope'], targets: { vitC: { custom: true, min: 100, max: 1800 } } });
assert(prefs.highlighted.includes('fiber') && !prefs.highlighted.includes('nope'), 'unknown highlight ids are dropped');
assert(prefs.targets.vitC.min === 100, 'custom targets persist through normalization');
assert(defaultMicroPrefs().highlighted.length === 8, 'default highlights should pin 8 nutrients');

const mergedPrefs = mergeMicroPrefs({ highlighted: ['fiber'], updatedAt: 1 }, { highlighted: ['zinc', 'iron', 'vitC', 'vitD'], updatedAt: 9 });
assert(mergedPrefs.updatedAt === 9, 'newer micronutrient prefs should win a sync merge');

const merged = mergeStates(
  { ...defaultState(), microPrefs: { highlighted: ['fiber', 'vitD', 'zinc', 'iron'], updatedAt: 2 } },
  { ...defaultState(), microPrefs: { highlighted: ['calcium', 'vitC', 'zinc', 'iron'], updatedAt: 1 } }
);
assert(merged.microPrefs.highlighted[0] === 'fiber', 'local newer micro prefs should survive merge');

const state = { ...defaultState(), microPrefs: defaultMicroPrefs(), onboarding: { status: 'completed', answers: { sex: 'female', age: 32 } } };
const report = dayMicroReport(day, state);
assert(report.scores.length === 4, 'daily report should include four category scores');
assert(report.highlighted.length === 8, 'daily report should show highlighted rings');
assert(report.targets.vitC.min === 75, 'report targets should follow the female profile');

const diaryHtml = renderDiary(state, { date: '2026-12-21', diaryPane: 'diary' }, day);
assert(diaryHtml.includes('Daily report') && diaryHtml.includes('open-micro-report'), 'diary should expose the micronutrient entry point');
assert(diaryHtml.includes('Breakfast') && diaryHtml.includes('Energy'), 'diary meal cards stay in place');

const reportHtml = renderMicroReport(state, { date: '2026-12-21' }, day);
assert(reportHtml.includes('Highlighted nutrients') && reportHtml.includes('Ratio gauges'), 'daily report should render scores and gauges');
assert(reportHtml.includes('Vitamin C') && reportHtml.includes('Omega-6 : Omega-3'), 'report should list vitamins and balance ratios');

const sheetHtml = renderNutrientSheet(state, day, 'vitC');
assert(sheetHtml.includes('Top sources today') && sheetHtml.includes('Spinach, raw'), 'drilldown should rank today\'s sources');
assert(sheetHtml.includes('Use custom targets') && sheetHtml.includes('Max threshold'), 'drilldown should include custom target controls');

const liquorDay = {
  meals: {
    breakfast: [],
    lunch: [],
    dinner: [{ ...diaryItemFromFood(vodka, 1, 'v1'), alcohol: true }],
    snacks: [],
  },
};
const liquorHtml = renderDiary(state, { date: '2026-12-21', diaryPane: 'diary' }, liquorDay);
assert(liquorHtml.includes(ALCOHOL_WARNING), 'logging liquor should still show the muscle warning');

console.log(`OK: micronutrient data for ${FOODS.length} foods, daily totals, DRIs, sources, and ratios`);
