import { foodFromCatalogRow } from '../data/foodSearch.js';
import { getSupabase, isCloudConfigured } from './supabase.js';

export { isCloudConfigured };

function empty(status) {
  return { status, foods: [] };
}

export async function searchCatalog(query, limit = 30) {
  const q = String(query || '').trim();
  if (q.length < 2) return empty('idle');
  const supabase = getSupabase();
  if (!supabase) return empty('offline');
  const { data, error } = await supabase.rpc('search_foods', { q, lim: limit });
  if (error) return empty('error');
  const foods = [];
  for (const row of data || []) {
    const food = foodFromCatalogRow(row);
    if (food) foods.push(food);
  }
  return { status: 'ready', foods };
}

export async function lookupCatalogBarcode(code) {
  const digits = String(code || '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return null;
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('lookup_food_barcode', { code: digits });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? foodFromCatalogRow(row) : null;
}
