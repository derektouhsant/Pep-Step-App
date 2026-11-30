#!/usr/bin/env node
/**
 * Load data/catalog/usda_foods.csv and data/catalog/off_foods.csv into Supabase.
 *
 * Run this on your own computer after the import scripts. It needs the service
 * role key, which must stay out of the app and out of .env.local.
 *
 *   SUPABASE_URL="https://YOUR_PROJECT.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="paste-the-service-role-key" \
 *   node scripts/load-food-catalog.mjs
 *
 * Get both values from Supabase → Project Settings → API.
 * The URL is the Project URL. The key is the service_role secret, not the anon key.
 * Running this again updates the same foods instead of adding duplicates.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', 'catalog');
const BATCH = 400;

const FILES = [
  {
    file: 'usda_foods.csv',
    table: 'usda_foods',
    numbers: ['fdc_id', 'grams', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar'],
    nullable: new Set(['grams', 'fiber', 'sugar']),
  },
  {
    file: 'off_foods.csv',
    table: 'off_foods',
    numbers: ['grams', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar'],
    nullable: new Set(['grams', 'fiber', 'sugar']),
  },
];

function parseCsvRecords(text) {
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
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
    } else if (c === '\n') {
      if (field.endsWith('\r')) field = field.slice(0, -1);
      row.push(field);
      field = '';
      if (!(row.length === 1 && row[0] === '')) rows.push(row);
      row = [];
    } else if (c !== '\r') field += c;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function rowObject(header, record, spec) {
  const item = {};
  header.forEach((name, index) => {
    const raw = record[index] ?? '';
    if (name === 'servings') {
      item.servings = raw ? JSON.parse(raw) : [];
      return;
    }
    if (spec.numbers.includes(name)) {
      if (raw === '' && spec.nullable.has(name)) item[name] = null;
      else item[name] = Number(raw);
      return;
    }
    item[name] = raw;
  });
  return item;
}

async function postBatch(url, key, table, rows, attempt = 1) {
  const response = await fetch(`${url}/rest/v1/${table}?on_conflict=id`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(rows),
  });
  if (response.ok) return;
  const detail = await response.text();
  if (attempt < 4 && (response.status === 429 || response.status >= 500)) {
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    return postBatch(url, key, table, rows, attempt + 1);
  }
  throw new Error(`Loading ${table} failed (${response.status}). ${detail.slice(0, 300)}`);
}

async function loadFile(url, key, spec) {
  const file = path.join(dir, spec.file);
  if (!existsSync(file)) {
    throw new Error(`Missing ${file}. Run the matching import script first.`);
  }
  console.log(`Loading ${spec.file} (${(statSync(file).size / 1024 / 1024).toFixed(1)} MB) into ${spec.table}`);
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let header = null;
  let batch = [];
  let buffer = '';
  let inQuotes = false;
  let loaded = 0;

  const flush = async () => {
    if (!buffer.trim()) return;
    const [record] = parseCsvRecords(`${buffer}\n`);
    buffer = '';
    if (!record) return;
    if (!header) {
      header = record.map((name) => name.replace(/^\uFEFF/, ''));
      return;
    }
    batch.push(rowObject(header, record, spec));
    if (batch.length >= BATCH) {
      const rows = batch;
      batch = [];
      await postBatch(url, key, spec.table, rows);
      loaded += rows.length;
      if (loaded % 4000 === 0) console.log(`  ${spec.table}: ${loaded}`);
    }
  };

  for await (const line of lines) {
    buffer += (buffer ? '\n' : '') + line;
    for (let i = 0; i < line.length; i += 1) {
      if (line[i] !== '"') continue;
      let quotes = 1;
      while (line[i + 1] === '"') {
        quotes += 1;
        i += 1;
      }
      if (quotes % 2 === 1) inQuotes = !inQuotes;
    }
    if (!inQuotes) await flush();
  }
  if (buffer) await flush();
  if (batch.length) {
    await postBatch(url, key, spec.table, batch);
    loaded += batch.length;
  }
  console.log(`  ${spec.table}: ${loaded} foods`);
  return loaded;
}

async function main() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) {
    console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in this command.');
    console.error('Do not put the service role key in .env.local. The app only uses the anon key.');
    process.exit(1);
  }
  if (url.includes('YOUR_PROJECT') || key.includes('paste-the-service-role')) {
    console.error('Replace the example SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running this.');
    process.exit(1);
  }
  const counts = {};
  for (const spec of FILES) counts[spec.table] = await loadFile(url, key, spec);
  console.log('Done.', counts);
  console.log('Search in the app should now use the full catalog. The anon key is unchanged.');
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
