#!/usr/bin/env node
/**
 * Optional. Serves the generated CSVs with the same two calls the app makes,
 * so you can try search on this computer before loading Supabase.
 *
 *   node scripts/preview-food-catalog.mjs
 *   VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=preview npm run dev
 *
 * The preview key is not a Supabase key. Do not set it in .env.local.
 */
import { createReadStream, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { foodFromCatalogRow, rankCatalogFoods } from '../src/data/foodSearch.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', 'catalog');
const port = Number(process.env.PORT || 54321);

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

async function loadCsv(file, source) {
  if (!existsSync(file)) return [];
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let header = null;
  let buffer = '';
  let inQuotes = false;
  const foods = [];
  const take = (record) => {
    if (!header) {
      header = record;
      return;
    }
    const row = { source };
    header.forEach((name, index) => {
      row[name] = record[index] ?? '';
    });
    const food = foodFromCatalogRow(row);
    if (food) foods.push(food);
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
    if (!inQuotes) {
      const [record] = parseCsvRecords(`${buffer}\n`);
      buffer = '';
      if (record) take(record);
    }
  }
  console.log(`  ${path.basename(file)}: ${foods.length}`);
  return foods;
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

const usda = await loadCsv(path.join(dir, 'usda_foods.csv'), 'usda');
const off = await loadCsv(path.join(dir, 'off_foods.csv'), 'off');
const foods = usda.concat(off);
const byBarcode = new Map();
for (const food of foods) {
  if (!food.barcode) continue;
  const current = byBarcode.get(food.barcode);
  if (!current || food.source === 'off') byBarcode.set(food.barcode, food);
}

function rpcRow(food) {
  return {
    id: food.id,
    source: food.source,
    name: food.name,
    brand: food.brand || '',
    serving: food.serving,
    grams: food.grams,
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    fiber: food.fiber,
    sugar: food.sugar,
    servings: food.portions || [],
  };
}

createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    });
    res.end();
    return;
  }
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    } catch {
      body = {};
    }
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    if (pathname.endsWith('/search_foods')) {
      const limit = Math.min(Math.max(Number(body.lim) || 30, 1), 40);
      send(res, 200, rankCatalogFoods(foods, body.q || '', limit).map(rpcRow));
      return;
    }
    if (pathname.endsWith('/lookup_food_barcode')) {
      const code = String(body.code || '').replace(/\D/g, '');
      const hit = byBarcode.get(code);
      send(res, 200, hit ? [rpcRow(hit)] : []);
      return;
    }
    send(res, 200, []);
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Food catalog preview on http://127.0.0.1:${port} (${foods.length} foods)`);
});
