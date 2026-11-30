#!/usr/bin/env node
/**
 * Download USDA FoodData Central bulk CSVs and write data/catalog/usda_foods.csv.
 *
 * Sources (public domain, U.S. government work):
 *   Foundation Foods 2026-04-30
 *     The October 2026 foundation zip does not include food.csv or food_nutrient.csv.
 *   SR Legacy 2018-04 (final Standard Reference release)
 *   FNDDS survey foods 2024-10-31
 *   Branded Foods 2026-10-29 (United States, still in date)
 *
 *   node scripts/import-usda.mjs
 *   node scripts/import-usda.mjs --skip-branded
 *   node scripts/import-usda.mjs --cache /tmp/fdc
 *
 * Does not talk to Supabase and does not read .env.local.
 */
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  CARBS,
  FAT,
  FIBER,
  PROTEIN,
  brandedDedupeKey,
  buildServings,
  cleanText,
  csvLine,
  genericDedupeKey,
  isUsMarket,
  normalizeFoodKey,
  optionalMacro,
  parseNumber,
  per100Complete,
  pickEnergy,
  pickSugar,
  resolveNutrientId,
  usableName,
} from './lib/foodImport.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SOURCES = [
  {
    key: 'foundation',
    label: 'Foundation Foods',
    url: 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_csv_2026-04-30.zip',
    file: 'foundation-2026-04-30.zip',
    dataType: 'foundation_food',
    rank: 1,
    branded: false,
  },
  {
    key: 'sr_legacy',
    label: 'SR Legacy',
    url: 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip',
    file: 'sr-legacy-2018-04.zip',
    dataType: 'sr_legacy_food',
    rank: 2,
    branded: false,
  },
  {
    key: 'survey',
    label: 'FNDDS',
    url: 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_csv_2024-10-31.zip',
    file: 'survey-fndds-2024-10-31.zip',
    dataType: 'survey_fndds_food',
    rank: 3,
    branded: false,
  },
  {
    key: 'branded',
    label: 'Branded Foods',
    url: 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_branded_food_csv_2026-10-29.zip',
    file: 'branded-2026-10-29.zip',
    dataType: 'branded_food',
    rank: 4,
    branded: true,
  },
];

const COLUMNS = [
  'id',
  'fdc_id',
  'data_type',
  'name',
  'brand',
  'barcode',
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

const skipBranded = process.argv.includes('--skip-branded');
const cacheDir = path.resolve(argValue('--cache', path.join(root, 'data', 'catalog', 'cache')));
const outDir = path.join(root, 'data', 'catalog');
const outFile = path.join(outDir, 'usda_foods.csv');
const dbFile = path.join(cacheDir, 'usda-build.sqlite');

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 1000) {
    try {
      execFileSync('unzip', ['-t', '-q', dest], { stdio: 'ignore' });
      console.log(`Using cached ${path.basename(dest)}`);
      return;
    } catch {
      console.log(`Cached ${path.basename(dest)} is incomplete. Downloading again.`);
    }
  }
  console.log(`Downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Could not download USDA file (${response.status}): ${url}`);
  }
  const tmp = `${dest}.part`;
  const file = createWriteStream(tmp);
  await finished(Readable.fromWeb(response.body).pipe(file));
  const { renameSync } = await import('node:fs');
  renameSync(tmp, dest);
  execFileSync('unzip', ['-t', '-q', dest], { stdio: 'ignore' });
}

function zipEntry(zip, suffix) {
  const listing = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const hit = listing
    .split('\n')
    .map((line) => line.trim())
    .find((name) => name.endsWith(`/${suffix}`) || name === suffix);
  if (!hit) throw new Error(`Could not find ${suffix} inside ${path.basename(zip)}`);
  return hit;
}

function openZipCsv(zip, suffix) {
  const entry = zipEntry(zip, suffix);
  const child = spawn('unzip', ['-p', zip, entry], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  child.on('close', (code) => {
    if (code && code !== 0) child.stdout.destroy(new Error(stderr || `unzip exited ${code}`));
  });
  return child.stdout;
}

async function forEachCsvRow(stream, onRow) {
  let field = '';
  let row = [];
  let inQuotes = false;
  let header = null;

  const endRecord = () => {
    if (field.endsWith('\r')) field = field.slice(0, -1);
    row.push(field);
    field = '';
    const record = row;
    row = [];
    if (record.length === 1 && record[0] === '') return;
    if (!header) {
      header = record.map((name) => name.replace(/^\uFEFF/, '').trim());
      return;
    }
    onRow(header, record);
  };

  for await (const chunk of stream) {
    const text = chunk.toString('utf8');
    for (let i = 0; i < text.length; i += 1) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n') endRecord();
      else if (c !== '\r') field += c;
    }
  }
  if (field.length || row.length) endRecord();
}

function col(header, record, name) {
  const index = header.indexOf(name);
  if (index < 0) return '';
  return record[index] ?? '';
}

function openDb() {
  if (existsSync(dbFile)) rmSync(dbFile);
  const db = new DatabaseSync(dbFile);
  db.exec(`
    pragma journal_mode = off;
    pragma synchronous = off;
    pragma temp_store = memory;
    create table food (
      fdc_id integer primary key,
      data_type text not null,
      rank integer not null,
      name text not null,
      brand text not null default '',
      barcode text not null default '',
      dedupe_key text not null,
      serving_label text not null default '',
      serving_grams real
    );
    create table nut (
      fdc_id integer not null,
      nutrient_id integer not null,
      amount real not null
    );
    create table portion (
      fdc_id integer not null,
      seq integer not null,
      amount real,
      unit_id integer,
      description text,
      modifier text,
      grams real
    );
    create table unit (
      id integer primary key,
      name text not null
    );
  `);
  return db;
}

async function loadUnits(db, zip) {
  const insert = db.prepare('insert into unit (id, name) values (?, ?)');
  db.exec('begin');
  await forEachCsvRow(openZipCsv(zip, 'measure_unit.csv'), (header, record) => {
    const id = parseNumber(col(header, record, 'id'));
    const name = cleanText(col(header, record, 'name'), 40);
    if (id == null || !name) return;
    insert.run(id, name);
  });
  db.exec('commit');
}

async function loadFoods(db, source, zip, kept) {
  const insert = db.prepare(
    `insert or ignore into food
      (fdc_id, data_type, rank, name, brand, barcode, dedupe_key, serving_label, serving_grams)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  let seen = 0;
  let keptCount = 0;
  db.exec('begin');
  await forEachCsvRow(openZipCsv(zip, 'food.csv'), (header, record) => {
    if (col(header, record, 'data_type') !== source.dataType) return;
    const fdcId = parseNumber(col(header, record, 'fdc_id'));
    const name = usableName(col(header, record, 'description'));
    if (fdcId == null || !name) return;
    seen += 1;
    const key = genericDedupeKey(name);
    if (!key) return;
    insert.run(fdcId, source.dataType, source.rank, name, '', '', key, '', null);
    kept.add(fdcId);
    keptCount += 1;
    if (keptCount % 2000 === 0) console.log(`  ${source.label}: ${keptCount} foods`);
  });
  db.exec('commit');
  console.log(`  ${source.label}: kept ${keptCount} of ${seen} ${source.dataType} rows`);
  return keptCount;
}

function householdGrams(label, explicitGrams) {
  if (explicitGrams != null && explicitGrams > 0 && explicitGrams <= 2000) return explicitGrams;
  const match = String(label || '').match(/(\d+(?:[.,]\d+)?)\s*g\b/i);
  if (!match) return null;
  const n = parseNumber(match[1]);
  if (n == null || n <= 0 || n > 2000) return null;
  return n;
}

function usefulHousehold(label) {
  const text = cleanText(label, 80);
  if (!text || /^amount per serving$/i.test(text)) return '';
  return text;
}

async function loadBranded(db, source, zip, kept) {
  db.exec(`
    create table if not exists package (
      fdc_id integer primary key,
      brand text not null default '',
      barcode text not null default '',
      household text not null default '',
      grams real
    );
  `);
  const insertPackage = db.prepare(
    `insert or ignore into package (fdc_id, brand, barcode, household, grams) values (?, ?, ?, ?, ?)`
  );
  let packages = 0;
  console.log(`  ${source.label}: reading package details`);
  db.exec('begin');
  await forEachCsvRow(openZipCsv(zip, 'branded_food.csv'), (header, record) => {
    const fdcId = parseNumber(col(header, record, 'fdc_id'));
    if (fdcId == null) return;
    if (cleanText(col(header, record, 'discontinued_date'), 40)) return;
    if (!isUsMarket(col(header, record, 'market_country'))) return;
    const brand = cleanText(col(header, record, 'brand_name') || col(header, record, 'brand_owner'), 80);
    const digits = String(col(header, record, 'gtin_upc') || '').replace(/\D/g, '');
    const household = usefulHousehold(col(header, record, 'household_serving_fulltext'));
    const size = parseNumber(col(header, record, 'serving_size'));
    const unit = cleanText(col(header, record, 'serving_size_unit'), 20).toLowerCase();
    const explicit = size != null && (unit === 'g' || unit === 'grm' || unit === 'gram' || unit === 'grams') ? size : null;
    insertPackage.run(fdcId, brand, digits.length >= 8 && digits.length <= 14 ? digits : '', household, householdGrams(household, explicit));
    packages += 1;
    if (packages % 100000 === 0) {
      db.exec('commit');
      db.exec('begin');
      console.log(`  ${source.label}: ${packages} in-date United States packages`);
    }
  });
  db.exec('commit');
  console.log(`  ${source.label}: ${packages} in-date United States packages`);

  db.exec('create table if not exists food_name (fdc_id integer primary key, name text not null)');
  const insertName = db.prepare('insert or ignore into food_name (fdc_id, name) values (?, ?)');
  let scanned = 0;
  db.exec('begin');
  await forEachCsvRow(openZipCsv(zip, 'food.csv'), (header, record) => {
    scanned += 1;
    if (scanned % 200000 === 0) console.log(`  ${source.label}: scanned ${scanned} food rows`);
    if (col(header, record, 'data_type') !== 'branded_food') return;
    const fdcId = parseNumber(col(header, record, 'fdc_id'));
    const name = usableName(col(header, record, 'description'));
    if (fdcId == null || !name) return;
    insertName.run(fdcId, name);
  });
  db.exec('commit');
  console.log(`  ${source.label}: joining names to packages`);
  const joined = db.prepare(
    `select p.fdc_id, n.name, p.brand, p.barcode, p.household, p.grams
     from package p
     join food_name n using (fdc_id)
     where p.fdc_id > ?
     order by p.fdc_id
     limit 5000`
  );
  const insert = db.prepare(
    `insert or ignore into food
      (fdc_id, data_type, rank, name, brand, barcode, dedupe_key, serving_label, serving_grams)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  let keptCount = 0;
  let lastId = 0;
  for (;;) {
    const rows = joined.all(lastId);
    if (!rows.length) break;
    db.exec('begin');
    for (const extra of rows) {
      lastId = extra.fdc_id;
      const key = brandedDedupeKey(extra.barcode ? { barcode: extra.barcode } : { brand: extra.brand, name: extra.name });
      if (!key) continue;
      insert.run(extra.fdc_id, 'branded_food', source.rank, extra.name, extra.brand, extra.barcode, key, extra.household, extra.grams);
      kept.add(extra.fdc_id);
      keptCount += 1;
    }
    db.exec('commit');
    if (keptCount % 50000 < 5000) console.log(`  ${source.label}: ${keptCount} foods`);
  }
  db.exec('drop table package');
  db.exec('drop table food_name');
  console.log(`  ${source.label}: kept ${keptCount} foods before nutrient checks`);
  return keptCount;
}

async function loadNutrients(db, zip, kept) {
  const insert = db.prepare('insert into nut (fdc_id, nutrient_id, amount) values (?, ?, ?)');
  let rows = 0;
  let written = 0;
  db.exec('begin');
  await forEachCsvRow(openZipCsv(zip, 'food_nutrient.csv'), (header, record) => {
    rows += 1;
    const nutrientId = resolveNutrientId(col(header, record, 'nutrient_id'));
    if (nutrientId == null) return;
    const fdcId = Number(col(header, record, 'fdc_id'));
    if (!kept.has(fdcId)) return;
    const amount = parseNumber(col(header, record, 'amount'));
    if (amount == null) return;
    insert.run(fdcId, nutrientId, amount);
    written += 1;
    if (written % 200000 === 0) {
      db.exec('commit');
      db.exec('begin');
      console.log(`  nutrients kept ${written}`);
    }
  });
  db.exec('commit');
  console.log(`  nutrients: kept ${written} values from ${rows} rows`);
}

async function loadPortions(db, zip, kept) {
  let entry = null;
  try {
    entry = zipEntry(zip, 'food_portion.csv');
  } catch {
    console.log('  no food_portion.csv in this file');
    return;
  }
  void entry;
  const insert = db.prepare(
    `insert into portion (fdc_id, seq, amount, unit_id, description, modifier, grams)
     values (?, ?, ?, ?, ?, ?, ?)`
  );
  let written = 0;
  db.exec('begin');
  await forEachCsvRow(openZipCsv(zip, 'food_portion.csv'), (header, record) => {
    const fdcId = Number(col(header, record, 'fdc_id'));
    if (!kept.has(fdcId)) return;
    const grams = parseNumber(col(header, record, 'gram_weight'));
    if (grams == null || grams <= 0 || grams > 2000) return;
    insert.run(
      fdcId,
      Number(col(header, record, 'seq_num')) || written,
      parseNumber(col(header, record, 'amount')),
      parseNumber(col(header, record, 'measure_unit_id')),
      cleanText(col(header, record, 'portion_description'), 80),
      cleanText(col(header, record, 'modifier'), 40),
      grams
    );
    written += 1;
    if (written % 100000 === 0) {
      db.exec('commit');
      db.exec('begin');
    }
  });
  db.exec('commit');
  console.log(`  portions: ${written}`);
}

function dedupe(db) {
  const before = db.prepare('select count(*) as n from food').get().n;
  db.exec(`
    delete from food
    where fdc_id in (
      select fdc_id from (
        select fdc_id,
               row_number() over (partition by dedupe_key order by rank, fdc_id) as rn
        from food
      )
      where rn > 1
    );
  `);
  const after = db.prepare('select count(*) as n from food').get().n;
  console.log(`Deduped foods: ${before} → ${after}`);
  return { before, after };
}

async function writeCsv(db) {
  const units = new Map();
  for (const row of db.prepare('select id, name from unit').all()) units.set(row.id, row.name);

  console.log('Indexing nutrient rows…');
  db.exec('create index if not exists nut_fdc on nut (fdc_id)');
  db.exec('create index if not exists portion_fdc on portion (fdc_id, seq)');

  const page = db.prepare(
    `select fdc_id, data_type, name, brand, barcode, serving_label, serving_grams
     from food where fdc_id > ? order by fdc_id limit 2000`
  );
  const nuts = db.prepare('select nutrient_id, amount from nut where fdc_id = ?');
  const portions = db.prepare(
    'select seq, amount, unit_id, description, modifier, grams from portion where fdc_id = ? order by seq'
  );

  mkdirSync(outDir, { recursive: true });
  const out = createWriteStream(outFile);
  out.write(csvLine(COLUMNS));

  const counts = { foundation_food: 0, sr_legacy_food: 0, survey_fndds_food: 0, branded_food: 0, dropped: 0 };
  let written = 0;
  let last = 0;
  for (;;) {
    const foods = page.all(last);
    if (!foods.length) break;
    for (const food of foods) {
      last = food.fdc_id;
      const amounts = new Map();
      for (const nut of nuts.all(food.fdc_id)) amounts.set(nut.nutrient_id, nut.amount);
      const per100 = {
        calories: pickEnergy(amounts),
        protein: amounts.get(PROTEIN) ?? null,
        carbs: amounts.get(CARBS) ?? null,
        fat: amounts.get(FAT) ?? null,
        fiber: optionalMacro(amounts.get(FIBER)),
        sugar: optionalMacro(pickSugar(amounts)),
      };
      if (!per100Complete(per100)) {
        counts.dropped += 1;
        continue;
      }
      const rawPortions = [];
      if (food.serving_grams || food.serving_label) {
        rawPortions.push({
          amount: null,
          unitName: '',
          description: food.serving_label,
          modifier: '',
          grams: food.serving_grams,
        });
      }
      for (const portion of portions.all(food.fdc_id)) {
        rawPortions.push({
          amount: portion.amount,
          unitName: units.get(portion.unit_id) || '',
          description: portion.description,
          modifier: portion.modifier,
          grams: portion.grams,
        });
      }
      const servings = buildServings(per100, rawPortions);
      const primary = servings[0];
      if (!primary) {
        counts.dropped += 1;
        continue;
      }
      const search = normalizeFoodKey(`${food.brand} ${food.name}`);
      const ok = out.write(
        csvLine([
          `usda-${food.fdc_id}`,
          food.fdc_id,
          food.data_type,
          food.name,
          food.brand || '',
          food.barcode || '',
          primary.label,
          primary.grams,
          primary.calories,
          primary.protein,
          primary.carbs,
          primary.fat,
          primary.fiber ?? '',
          primary.sugar ?? '',
          JSON.stringify(servings),
          search,
        ])
      );
      if (!ok) await once(out, 'drain');
      counts[food.data_type] = (counts[food.data_type] || 0) + 1;
      written += 1;
      if (written % 25000 === 0) console.log(`  wrote ${written}`);
    }
  }
  out.end();
  await finished(out);
  return { counts, written };
}

async function main() {
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  const sources = SOURCES.filter((source) => !(skipBranded && source.branded));
  for (const source of sources) {
    await download(source.url, path.join(cacheDir, source.file));
  }

  const db = openDb();
  const kept = new Set();
  await loadUnits(db, path.join(cacheDir, sources[0].file));

  for (const source of sources) {
    const zip = path.join(cacheDir, source.file);
    console.log(`Reading ${source.label}`);
    if (source.branded) await loadBranded(db, source, zip, kept);
    else await loadFoods(db, source, zip, kept);
    await loadNutrients(db, zip, kept);
    await loadPortions(db, zip, kept);
    kept.clear();
  }

  const dedupeCounts = dedupe(db);
  console.log('Writing CSV (this step checks calories and macros)…');
  const { counts, written } = await writeCsv(db);
  db.close();
  const bytes = statSync(outFile).size;
  const summary = {
    source: 'USDA FoodData Central',
    license: 'Public domain (U.S. government work)',
    counts,
    written,
    dedupedFrom: dedupeCounts.before,
    dedupedTo: dedupeCounts.after,
    bytes,
    file: 'data/catalog/usda_foods.csv',
  };
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.join(outDir, 'usda-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
  console.log(`Wrote ${outFile} (${(bytes / 1024 / 1024).toFixed(1)} MB, ${written} foods)`);
}

main().catch((err) => {
  console.error(err?.stack || err?.message || err);
  process.exit(1);
});
