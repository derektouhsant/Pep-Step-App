import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOODS } from '../src/data/foods.js';
import {
  FOOD_DATA_CREDIT,
  catalogMatchScore,
  foodFromCatalogRow,
  foodWithPortion,
  loggedFoodName,
  mergeFoodResults,
  rankCatalogFoods,
  rankLocalFoods,
} from '../src/data/foodSearch.js';
import { renderMore } from '../src/views/more.js';
import { renderFoodSheet } from '../src/views/customForm.js';
import { renderDiary } from '../src/views/diary.js';
import { ALCOHOL_WARNING, isAlcoholFood } from '../src/data/alcohol.js';
import {
  buildServings,
  genericDedupeKey,
  isUsProduct,
  offServingGrams,
  per100Complete,
  portionLabel,
  brandedDedupeKey,
  resolveNutrientId,
  ENERGY_KCAL,
  PROTEIN,
} from './lib/foodImport.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const custom = [
  { id: 'custom-1', name: 'Banana smoothie', brand: '', serving: '1 glass', calories: 180, protein: 12, carbs: 20, fat: 4, custom: true },
  { id: 'custom-2', name: 'Chili', serving: '1 cup', calories: 240, protein: 18, carbs: 20, fat: 8, custom: true },
];

const local = rankLocalFoods([...custom, ...FOODS], 'banana');
assert(local[0].id === 'custom-1', 'a saved food that matches ranks ahead of the common list');
assert(local.some((food) => food.name === 'Banana'), 'the bundled banana still matches');

const chicken = catalogMatchScore(
  { name: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', searchText: 'chicken broilers or fryers breast meat only cooked roasted' },
  'chicken breast'
);
assert(chicken != null, 'chicken breast matches the longer USDA name');
const varied = rankCatalogFoods(
  [
    { name: 'Banana', brand: '', searchText: 'banana', serving: '100 g', calories: 89 },
    { name: 'Banana', brand: '', searchText: 'banana', serving: '1 medium', calories: 105 },
    { name: 'Bananas, raw', brand: '', searchText: 'bananas raw', serving: '1 medium (118 g)', calories: 105 },
  ],
  'banana',
  10
);
assert(varied.filter((food) => food.name === 'Banana').length === 1, 'the same name is not repeated');
assert(varied[0].serving === '1 medium', 'a household serving is kept when the name is the same');
assert(varied.some((food) => food.name === 'Bananas, raw'), 'a more specific banana stays in the list');
assert(catalogMatchScore({ name: 'Apple', searchText: 'apple' }, 'chicken breast') == null, 'unrelated foods do not match');

const remote = [
  foodFromCatalogRow({
    id: 'usda-1',
    source: 'usda',
    name: 'Bananas, raw',
    brand: '',
    serving: '1 medium (118 g)',
    grams: 118,
    calories: 105,
    protein: 1.3,
    carbs: 27,
    fat: 0.4,
    fiber: 3.1,
    sugar: 14,
    servings: [
      { label: '1 medium (118 g)', grams: 118, calories: 105, protein: 1.3, carbs: 27, fat: 0.4, fiber: 3.1, sugar: 14 },
      { label: '100 g', grams: 100, calories: 89, protein: 1.1, carbs: 22.8, fat: 0.3, fiber: 2.6, sugar: 12 },
    ],
  }),
];
const ready = mergeFoodResults({
  customFoods: custom,
  bundled: FOODS,
  remote,
  query: 'banana',
  remoteStatus: 'ready',
});
assert(ready.foods[0].id === 'custom-1', 'saved foods stay first when the catalog answers');
assert(ready.foods.some((food) => food.id === 'usda-1'), 'the catalog hit is included');
assert(!ready.foods.some((food) => food.name === 'Banana' && food.id !== 'custom-1' && !food.source), 'the bundled duplicate is not mixed in once the catalog answers');

const offline = mergeFoodResults({
  customFoods: custom,
  bundled: FOODS,
  remote: [],
  query: 'cheerios',
  remoteStatus: 'error',
});
assert(offline.source === 'error', 'a catalog error is reported');
assert(offline.foods.some((food) => food.name === 'Cheerios'), 'common foods stay searchable when the catalog is down');

const picked = foodWithPortion(remote[0], 1);
assert(picked.serving === '100 g' && picked.calories === 89, 'choosing 100 g uses that serving’s calories');
assert(loggedFoodName({ name: 'Greek Yogurt', brand: 'Chobani' }) === 'Chobani Greek Yogurt', 'a brand is included when the name does not already have it');
assert(loggedFoodName({ name: 'Cheerios', brand: 'Cheerios' }) === 'Cheerios', 'a brand already in the name is not repeated');

const sheet = renderFoodSheet({
  mealLabel: 'Lunch',
  sheet: { query: 'banana', prepared: true, catalog: true, remoteStatus: 'ready', catalogSource: 'remote', servings: 1 },
  foods: ready.foods,
});
assert(sheet.includes(FOOD_DATA_CREDIT), 'food search shows the data credit');
assert(sheet.includes('data-food-credit'), 'the credit is marked in the search sheet');
assert(sheet.includes('My item'), 'the saved match is still marked My item');
assert(sheet.includes('105 cal'), 'catalog macros are shown on the result');
assert(sheet.includes('Barcode (optional)'), 'barcode lookup is on the search sheet');

const detail = renderFoodSheet({
  mealLabel: 'Lunch',
  sheet: { food: remote[0], servings: 1 },
  foods: [],
});
assert(detail.includes('USDA FoodData Central'), 'the chosen USDA food names its source');
assert(detail.includes('1 medium (118 g)'), 'serving choices are shown');
assert(detail.includes('Fiber'), 'fiber is shown when the food has it');

const more = renderMore({}, { authEmail: '' }, { configured: false }, {});
assert(more.includes(FOOD_DATA_CREDIT), 'More explains where food data comes from');
assert(more.includes('Open Database License'), 'More links the Open Food Facts license');
assert(more.includes('https://world.openfoodfacts.org/'), 'More links Open Food Facts');
assert(more.includes('https://fdc.nal.usda.gov/'), 'More links USDA FoodData Central');

const per100 = { calories: 165, protein: 31, carbs: 0, fat: 3.6, fiber: 0, sugar: 0 };
assert(per100Complete(per100), 'a complete per-100 g row is kept');
assert(!per100Complete({ ...per100, calories: null }), 'a food missing calories is dropped');
assert(!per100Complete({ ...per100, protein: null }), 'a food missing protein is dropped');
assert(!per100Complete({ ...per100, calories: 1200 }), 'an impossible calorie value is dropped');
assert(!per100Complete({ calories: 12.5, protein: 22.3, carbs: 0, fat: 3.6 }), 'calories far below the macros are dropped');
assert(per100Complete({ calories: 85, protein: 0.1, carbs: 2.6, fat: 0 }), 'calories above the macros are kept');
const servings = buildServings(per100, [{ description: '4 oz', grams: 113 }]);
assert(servings[0].label.includes('4 oz') && servings[0].grams === 113, 'the household serving is kept');
assert(servings[0].calories === 186.5, 'calories scale from per 100 g to the serving');
assert(servings.some((item) => item.label === '100 g'), '100 g is always available');
assert(portionLabel({ description: '1 cup', grams: 246 }) === '1 cup (246 g)', 'a cup serving shows its grams');
assert(portionLabel({ description: '1 Bowl (28 g)', grams: 28 }) === '1 Bowl (28 g)', 'grams already in the label are not repeated');
assert(isUsProduct('en:united-states,en:france', ''), 'a United States tag is included');
assert(!isUsProduct('en:france', 'France'), 'a product that is not sold in the United States is skipped');
assert(offServingGrams('30 g', '') === 30, 'grams in the serving text are used');
assert(offServingGrams('1 cup (240 ml)', '240') == null, 'milliliters are not treated as grams');
assert(resolveNutrientId(1003) === PROTEIN, 'newer files use the nutrient id');
assert(resolveNutrientId(208) === ENERGY_KCAL, 'FNDDS files that store the nutrient number still count as calories');
assert(resolveNutrientId(301) == null, 'unrelated nutrients are ignored');
assert(genericDedupeKey('Bananas, raw') === genericDedupeKey('Bananas raw'), 'generic names dedupe ignoring punctuation');
assert(brandedDedupeKey({ barcode: '00016000119604' }).startsWith('b:'), 'branded foods dedupe on the barcode');

const sql = readFileSync(path.join(root, 'supabase/migrations/005_food_catalog.sql'), 'utf8');
for (const phrase of [
  'create table if not exists public.usda_foods',
  'create table if not exists public.off_foods',
  'usda_foods_select',
  'off_foods_select',
  'for select to anon, authenticated',
  'grant select on table public.usda_foods to anon, authenticated',
  'grant select on table public.off_foods to anon, authenticated',
  'revoke all on table public.usda_foods from anon, authenticated',
  'create or replace function public.search_foods',
  'create or replace function public.lookup_food_barcode',
  'security invoker',
  'distinct on (lower(name), lower(brand))',
  'pg_trgm',
  'gin_trgm_ops',
  'Open Database License',
]) {
  assert(sql.includes(phrase), `migration should include: ${phrase}`);
}
assert(!/service_role/i.test(sql), 'the migration does not grant the service role to the app');
assert(!/for insert|for update|for delete|for all/i.test(sql), 'catalog policies are read-only');

const app = readFileSync(path.join(root, 'src/app.js'), 'utf8');
const catalog = readFileSync(path.join(root, 'src/cloud/foodCatalog.js'), 'utf8');
assert(!/service_role/i.test(app + catalog), 'the app does not use the service role key');
assert(catalog.includes("rpc('search_foods'"), 'search goes through the read-only function');
assert(FOODS.length >= 80, 'the bundled common-food list is still in the app');

const vodkaHits = rankLocalFoods(FOODS, 'vodka');
assert(vodkaHits[0]?.name === 'Vodka', 'vodka ranks the straight spirit ahead of mixed drinks');
assert(vodkaHits.some((food) => food.name === 'Vodka soda'), 'vodka also finds the mixed drink');
assert(vodkaHits[0].calories === 97 && vodkaHits[0].carbs === 0 && vodkaHits[0].protein === 0 && vodkaHits[0].fat === 0, 'a vodka shot keeps alcohol calories with zero macros');
assert(rankLocalFoods(FOODS, 'liquor').some((food) => food.name === 'Liquor, distilled spirits'), 'liquor is searchable');
assert(rankLocalFoods(FOODS, 'spirits').some((food) => food.name === 'Liquor, distilled spirits'), 'distilled spirits are searchable');
assert(rankLocalFoods(FOODS, 'kahlua')[0]?.name === 'Kahlua, coffee liqueur', 'a brand name finds the coffee liqueur');
assert(rankLocalFoods(FOODS, 'margarita')[0]?.name === 'Margarita', 'a cocktail name finds the margarita');
assert(rankLocalFoods(FOODS, 'coffee')[0]?.name === 'Black coffee', 'plain coffee still ranks ahead of coffee liqueur');
assert(per100Complete({ calories: 231, protein: 0, carbs: 0, fat: 0 }), '80-proof spirits stay valid when calories come from alcohol');
assert(isAlcoholFood(FOODS.find((food) => food.name === 'Vodka')), 'vodka is an alcohol item');
assert(!isAlcoholFood(FOODS.find((food) => food.name === 'Banana')), 'banana is not an alcohol item');
assert(!isAlcoholFood({ name: 'Vodka', custom: true }), 'a custom food named vodka is not auto-tagged');

const vodkaSearch = renderFoodSheet({
  mealLabel: 'Snacks',
  sheet: { query: 'vodka', prepared: true, servings: 1 },
  foods: rankLocalFoods(FOODS, 'vodka'),
});
assert(vodkaSearch.includes('alcohol-tag'), 'liquor search rows show an alcohol tag');
assert(!vodkaSearch.includes('data-alcohol-warning'), 'the search list does not show the full warning until a liquor item is chosen');

const vodkaSheet = renderFoodSheet({
  mealLabel: 'Snacks',
  sheet: { food: FOODS.find((food) => food.name === 'Vodka'), servings: 1 },
  foods: [],
});
assert(vodkaSheet.includes('data-alcohol-warning'), 'choosing vodka shows the warning label');
assert(vodkaSheet.includes(ALCOHOL_WARNING), 'the vodka sheet uses the muscle warning copy');

const bananaSheet = renderFoodSheet({
  mealLabel: 'Lunch',
  sheet: { food: FOODS.find((food) => food.name === 'Banana'), servings: 1 },
  foods: [],
});
assert(!bananaSheet.includes('data-alcohol-warning'), 'choosing banana does not show the liquor warning');
assert(!bananaSheet.includes('alcohol-tag'), 'banana is not tagged as alcohol');

const vodkaDiary = renderDiary(
  { goals: { calories: 2200, carbs: 220, protein: 170, fat: 70, waterCups: 8 } },
  { date: '2026-12-21' },
  {
    water: 0,
    meals: {
      breakfast: [],
      lunch: [],
      dinner: [],
      snacks: [{ id: 'v1', name: 'Vodka', serving: '1.5 fl oz (1 shot)', calories: 97, carbs: 0, protein: 0, fat: 0, servings: 1, alcohol: true }],
    },
  }
);
assert(vodkaDiary.includes('data-alcohol-warning'), 'a logged vodka entry keeps the warning visible');
const bananaDiary = renderDiary(
  { goals: { calories: 2200, carbs: 220, protein: 170, fat: 70, waterCups: 8 } },
  { date: '2026-12-21' },
  {
    water: 0,
    meals: {
      breakfast: [],
      lunch: [{ id: 'b1', name: 'Banana', serving: '1 medium', calories: 105, carbs: 27, protein: 1.3, fat: 0.4, servings: 1 }],
      dinner: [],
      snacks: [],
    },
  }
);
assert(!bananaDiary.includes('data-alcohol-warning'), 'a logged banana does not show the liquor warning');

console.log(`OK: food search, ${FOODS.length} common foods, catalog migration`);
