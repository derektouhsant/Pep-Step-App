const KEY = 'pepstep:ai-log';
const LIMIT = 100;

export function isMissingAiLogTable(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const message = [error.message, error.details, error.hint].filter(Boolean).join(' ').toLowerCase();
  if (code === '42501' || /permission denied|row-level security|\brls\b|jwt/.test(message)) return false;
  if (!message.includes('ai_log_events')) return false;
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST204') return true;
  return /does not exist|schema cache|could not find|undefined table/.test(message);
}

export function readLocalAiLog() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearLocalAiLog() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

function remember(entry) {
  const next = [entry, ...readLocalAiLog()].slice(0, LIMIT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* the diary save still stands */
  }
  return next;
}

/**
 * Append-only correctness log. Signed-out use stays on the device.
 * Signed-in use also inserts ai_log_events when that table exists.
 * A missing table (migration not applied yet) does not block the log itself.
 */
export async function recordAiEvent(entry, { supabase, userId } = {}) {
  const row = {
    createdAt: new Date().toISOString(),
    rawText: String(entry.rawText || ''),
    parsed: entry.parsed || {},
    matches: entry.matches || {},
    confidence: entry.confidence === 'high' ? 'high' : 'low',
    action: entry.action,
    parser: entry.parser || '',
  };
  remember(row);
  if (!supabase || !userId) return { stored: 'device' };
  const { error } = await supabase.from('ai_log_events').insert({
    user_id: userId,
    raw_text: row.rawText,
    parsed: row.parsed,
    matches: row.matches,
    confidence: row.confidence,
    action: row.action,
  });
  if (!error) return { stored: 'cloud' };
  if (isMissingAiLogTable(error)) return { stored: 'device' };
  return { stored: 'device', error: error.message || 'Could not save the correctness log' };
}
