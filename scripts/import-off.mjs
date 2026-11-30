#!/usr/bin/env node
/**
 * Download the Open Food Facts product export and write data/catalog/off_foods.csv.
 *
 * Source: https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz
 * License: Open Database License (ODbL). This file is only the OFF table.
 * It is not mixed with USDA rows.
 *
 * Keeps products sold in the United States that have calories, protein, carbs, and fat.
 *   node scripts/import-off.mjs
 *   node scripts/import-off.mjs --cache /tmp/fdc/off.csv.gz
 *
 * Does not talk to Supabase and does not read .env.local.
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildServings,
  cleanText,
  csvLine,
  isUsProduct,
  normalizeFoodKey,
  offServingGrams,
  optionalMacro,
  parseNumber,
  per100Complete,
  usableName,
} from './lib/foodImport.mjs';

const URL = 'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'data', 'catalog');
const outFile = path.join(outDir, 'off_foods.csv');

const COLUMNS = [
  'id',
  'barcode',
  'name',
  'brand',
  'serving',
  'grams',
  'calories',
  'protein',
  'carbs',
  'fat',
  'fiber',
  'sugar',
  'servings',
  'search_text',
];

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return fallback;
  return process.argv[index + 1] || fallback;
}

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 1_000_000) {
    console.log(`Using cached ${dest}`);
    return;
  }
  console.log(`Downloading ${url}`);
  console.log('This file is about 1.5 GB. It can take a while.');
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Could not download Open Food Facts (${response.status})`);
  }
  const tmp = `${dest}.part`;
  const file = createWriteStream(tmp);
  await finished(Readable.fromWeb(response.body).pipe(file));
  const { renameSync } = await import('node:fs');
  renameSync(tmp, dest);
}

function indexOf(header, name) {
  const index = header.indexOf(name);
  if (index < 0) throw new Error(`Open Food Facts export is missing the “${name}” column.`);
  return index;
}

function cell(cols, index) {
  if (index < 0 || index >= cols.length) return '';
  return cols[index] ?? '';
}

async function main() {
  const cache = path.resolve(argValue('--cache', path.join(outDir, 'cache', 'off-products.csv.gz')));
  mkdirSync(path.dirname(cache), { recursive: true });
  mkdirSync(outDir, { recursive: true });
  await download(URL, cache);

  const out = createWriteStream(outFile);
  out.write(csvLine(COLUMNS));
  const seen = new Set();
  const stats = {
    rows: 0,
    us: 0,
    kept: 0,
    duplicate: 0,
    missing: 0,
    unnamed: 0,
  };

  const input = createReadStream(cache).pipe(createGunzip());
  let header = null;
  let col = null;
  let pending = Buffer.alloc(0);

  const handleLine = async (line) => {
    if (!header) {
      header = line.replace(/^\uFEFF/, '').split('\t');
      col = {
        code: indexOf(header, 'code'),
        name: indexOf(header, 'product_name'),
        short: header.indexOf('abbreviated_product_name'),
        brands: indexOf(header, 'brands'),
        serving: indexOf(header, 'serving_size'),
        quantity: indexOf(header, 'serving_quantity'),
        countries: indexOf(header, 'countries_tags'),
        countriesEn: header.indexOf('countries_en'),
        kcal: indexOf(header, 'energy-kcal_100g'),
        kj: header.indexOf('energy-kj_100g'),
        protein: indexOf(header, 'proteins_100g'),
        carbs: indexOf(header, 'carbohydrates_100g'),
        fat: indexOf(header, 'fat_100g'),
        fiber: header.indexOf('fiber_100g'),
        sugar: header.indexOf('sugars_100g'),
      };
      return;
    }
    stats.rows += 1;
    if (stats.rows % 250000 === 0) {
      console.log(`  read ${stats.rows} rows, kept ${stats.kept} United States foods`);
    }
    const fields = line.split('\t');
    if (!isUsProduct(cell(fields, col.countries), cell(fields, col.countriesEn))) return;
    stats.us += 1;
    // Copy the barcode. A sliced string would keep the whole product line in memory.
    const barcode = Buffer.from(String(cell(fields, col.code)).replace(/\D/g, ''), 'utf8').toString('utf8');
    if (barcode.length < 8 || barcode.length > 14) return;
    if (seen.has(barcode)) {
      stats.duplicate += 1;
      return;
    }
    const name = usableName(cell(fields, col.name) || cell(fields, col.short));
    if (!name) {
      stats.unnamed += 1;
      return;
    }
    let calories = parseNumber(cell(fields, col.kcal));
    if (calories == null && col.kj >= 0) {
      const kj = parseNumber(cell(fields, col.kj));
      if (kj != null) calories = kj / 4.184;
    }
    const per100 = {
      calories,
      protein: parseNumber(cell(fields, col.protein)),
      carbs: parseNumber(cell(fields, col.carbs)),
      fat: parseNumber(cell(fields, col.fat)),
      fiber: optionalMacro(parseNumber(cell(fields, col.fiber))),
      sugar: optionalMacro(parseNumber(cell(fields, col.sugar))),
    };
    if (!per100Complete(per100)) {
      stats.missing += 1;
      return;
    }
    const brand = cleanText(String(cell(fields, col.brands)).split(',')[0], 80);
    const grams = offServingGrams(cell(fields, col.serving), cell(fields, col.quantity));
    const household = cleanText(cell(fields, col.serving), 80);
    const servings = buildServings(per100, [
      { description: household, grams, amount: null, unitName: '', modifier: '' },
    ]);
    const primary = servings[0];
    if (!primary) {
      stats.missing += 1;
      return;
    }
    seen.add(barcode);
    const ok = out.write(
      csvLine([
        `off-${barcode}`,
        barcode,
        name,
        brand,
        primary.label,
        primary.grams,
        primary.calories,
        primary.protein,
        primary.carbs,
        primary.fat,
        primary.fiber ?? '',
        primary.sugar ?? '',
        JSON.stringify(servings),
        normalizeFoodKey(`${brand} ${name}`),
      ])
    );
    if (!ok) await once(out, 'drain');
    stats.kept += 1;
  };

  for await (const chunk of input) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    let start = 0;
    for (let i = 0; i < pending.length; i += 1) {
      if (pending[i] !== 10) continue;
      let line = pending.subarray(start, i).toString('utf8');
      if (line.endsWith('\r')) line = line.slice(0, -1);
      start = i + 1;
      await handleLine(line);
    }
    pending = start === 0 ? pending : Buffer.from(pending.subarray(start));
  }
  if (pending.length) {
    let line = pending.toString('utf8');
    if (line.endsWith('\r')) line = line.slice(0, -1);
    await handleLine(line);
  }

  out.end();
  await finished(out);
  const bytes = statSync(outFile).size;
  const summary = {
    source: 'Open Food Facts',
    license: 'Open Database License (ODbL)',
    rowsRead: stats.rows,
    unitedStates: stats.us,
    kept: stats.kept,
    droppedMissingMacros: stats.missing,
    droppedUnnamed: stats.unnamed,
    duplicates: stats.duplicate,
    bytes,
    file: 'data/catalog/off_foods.csv',
  };
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.join(outDir, 'off-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
  console.log(`Wrote ${outFile} (${(bytes / 1024 / 1024).toFixed(1)} MB, ${stats.kept} foods)`);
}

main().catch((err) => {
  console.error(err?.stack || err?.message || err);
  process.exit(1);
});
