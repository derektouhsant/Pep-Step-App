import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const { FOODS } = await import(pathToFileURL(path.join(root, 'src/data/foods.js')).href);
const { isAlcoholFood } = await import(pathToFileURL(path.join(root, 'src/data/alcohol.js')).href);
const { EXERCISES, BODY_PARTS, exercisesByPart } = await import(
  pathToFileURL(path.join(root, 'src/data/exercises.js')).href
);
const {
  INCLINE_VALUES,
  SPEED_VALUES,
  MINUTE_VALUES,
  SECOND_VALUES,
  treadmillBout,
  formatBout,
  isTreadmillBlock,
  workoutTreadmillLines,
  workoutSummary,
} = await import(pathToFileURL(path.join(root, 'src/data/treadmill.js')).href);

const foodCount = FOODS.length;
const exCount = EXERCISES.length;

if (foodCount < 80) {
  throw new Error(`Expected at least 80 sample foods, got ${foodCount}`);
}
if (exCount < 100 || exCount > 250) {
  throw new Error(`Expected 100–250 exercises, got ${exCount}`);
}

const missing = BODY_PARTS.filter((p) => exercisesByPart(p.id).length === 0);
if (missing.length) {
  throw new Error(`Missing exercises for: ${missing.map((p) => p.id).join(', ')}`);
}

if (FOODS.some((f) => !f.name || Number.isNaN(f.calories))) {
  throw new Error('Food data is malformed');
}

const vodka = FOODS.find((f) => f.name === 'Vodka');
if (!vodka || vodka.serving !== '1.5 fl oz (1 shot)' || vodka.calories !== 97 || vodka.carbs !== 0 || vodka.protein !== 0 || vodka.fat !== 0) {
  throw new Error('Vodka should be a 97 kcal 80-proof shot with no macros');
}
if (!FOODS.some((f) => f.name === 'Liquor, distilled spirits')) {
  throw new Error('The bundled list should include liquor');
}
const spiritShot = FOODS.filter((f) => f.serving === '1.5 fl oz (1 shot)' && f.calories === 97 && f.carbs === 0 && f.protein === 0 && f.fat === 0);
if (spiritShot.length < 10) {
  throw new Error(`Expected the core 80-proof spirits, got ${spiritShot.length}`);
}
const liquorNames = [
  'Liquor, distilled spirits',
  'Vodka',
  'Tequila',
  'Whiskey',
  'Bourbon',
  'Scotch',
  'Rye whiskey',
  'Rum',
  'White rum',
  'Dark rum',
  'Spiced rum',
  'Gin',
  'Brandy',
  'Cognac',
  'Mezcal',
  'Sake',
  'Soju',
  'Fireball, cinnamon whiskey',
  'Baileys, Irish cream',
  'Kahlua, coffee liqueur',
  'Triple sec',
  'Amaretto',
  'Jagermeister',
  'Peach schnapps',
  'Aperol',
  'Campari',
  'Vodka soda',
  'Rum and Coke',
  'Gin and tonic',
  'Margarita',
  'Old fashioned',
  'Whiskey sour',
  'Moscow mule',
  'Paloma',
  'Espresso martini',
  'Long Island iced tea',
];
for (const name of liquorNames) {
  const food = FOODS.find((item) => item.name === name);
  if (!food?.alcohol || !isAlcoholFood(food)) {
    throw new Error(`${name} should carry the alcohol warning flag`);
  }
}
if (FOODS.filter((food) => food.alcohol).length !== liquorNames.length) {
  throw new Error('Only the liquor list should be tagged alcohol');
}
if (FOODS.some((food) => !liquorNames.includes(food.name) && (food.alcohol || isAlcoholFood(food)))) {
  throw new Error('A non-liquor food was tagged as alcohol');
}

const treadmill = EXERCISES.find((e) => e.id === 'treadmill');
if (!treadmill || treadmill.log !== 'treadmill' || treadmill.bodyPart !== 'cardio') {
  throw new Error('Treadmill exercise missing from the cardio list');
}
if (INCLINE_VALUES[0] !== 0 || INCLINE_VALUES.at(-1) !== 15 || INCLINE_VALUES[1] !== 0.5) {
  throw new Error(`Unexpected incline range: ${INCLINE_VALUES[0]}…${INCLINE_VALUES.at(-1)}`);
}
if (SPEED_VALUES[0] !== 1 || SPEED_VALUES.at(-1) !== 12 || SPEED_VALUES.length !== 111) {
  throw new Error(`Unexpected speed range (${SPEED_VALUES.length} values)`);
}
if (MINUTE_VALUES.at(-1) !== 180 || SECOND_VALUES.length !== 60) {
  throw new Error('Unexpected time wheels');
}

const bout = treadmillBout({ incline: 2.2, speed: 6.04, durationSec: 125 });
if (bout.kind !== 'treadmill' || bout.incline !== 2 || bout.speed !== 6 || bout.durationSec !== 125 || bout.done) {
  throw new Error(`Treadmill bout snapped wrong: ${JSON.stringify(bout)}`);
}
const label = formatBout(bout);
if (label !== '2.0% incline · 6.0 mph · 2:05') {
  throw new Error(`Unexpected bout label: ${label}`);
}
if (isTreadmillBlock({ log: 'strength', sets: [{ weight: 95, reps: 5, done: true }] })) {
  throw new Error('Strength sets should not look like treadmill bouts');
}
const lines = workoutTreadmillLines({
  exercises: [{ name: 'Treadmill', log: 'treadmill', sets: [bout] }],
});
if (lines.length !== 1 || !lines[0].includes('2:05')) {
  throw new Error(`History line missing treadmill bout: ${lines.join(' | ')}`);
}
const summary = workoutSummary({
  exercises: [
    { name: 'Bench', log: 'strength', sets: [{ weight: 95, reps: 5 }] },
    { name: 'Treadmill', log: 'treadmill', sets: [bout] },
  ],
});
if (!summary.startsWith('2 exercises · ') || !summary.includes('6.0 mph')) {
  throw new Error(`Workout summary dropped cardio: ${summary}`);
}

console.log(`OK: ${foodCount} foods, ${exCount} exercises across ${BODY_PARTS.length} body parts`);
