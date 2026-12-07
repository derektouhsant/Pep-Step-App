import { getSupabase } from '../cloud/supabase.js';
import { todayISO } from '../utils.js';
import { buildCoachContext, coachReply } from './coach.js';
import { guardText, normalizeIntent, unclearIntent } from './intent.js';
import { mockParse } from './mockParse.js';
import { matchSnapshot, resolveIntent, summarize } from './resolve.js';

let edgeUnavailable = false;

function parserFlag(options) {
  if (options.parser) return String(options.parser);
  const env = import.meta.env;
  return env && env.VITE_AI_PARSER ? String(env.VITE_AI_PARSER) : '';
}

async function loadIntent(text, options) {
  const flag = parserFlag(options);
  if (flag === 'mock') return { intent: mockParse(text), mode: 'mock', provider: '' };
  const supabase = options.supabase === undefined ? getSupabase() : options.supabase;
  const signedIn = Boolean(options.userId);
  const tryEdge = flag === 'edge' || (flag !== 'mock' && signedIn && supabase && !edgeUnavailable);
  if (!tryEdge) return { intent: mockParse(text), mode: 'mock', provider: '' };
  try {
    const { data, error } = await supabase.functions.invoke('ai-parse', {
      body: {
        text,
        context: options.context || null,
        history: Array.isArray(options.history) ? options.history.slice(-8) : [],
      },
    });
    if (!error && data?.ok && data.intent) {
      edgeUnavailable = false;
      return { intent: data.intent, mode: data.mode === 'guardrail' ? 'guardrail' : 'llm', provider: data.provider || '' };
    }
  } catch {
    /* The preview still runs. */
  }
  if (flag !== 'edge') edgeUnavailable = true;
  if (flag === 'edge') return { intent: unclearIntent(), mode: 'error', provider: '' };
  return { intent: mockParse(text), mode: 'mock', provider: '' };
}

export async function interpret(text, options = {}) {
  const rawText = String(text || '').trim();
  const blocked = guardText(rawText);
  if (blocked) {
    return pack(rawText, blocked, { mode: 'guardrail', provider: '' }, options);
  }
  const loaded = await loadIntent(rawText, options);
  const intent = normalizeIntent(loaded.intent);
  if (guardText(rawText)) {
    return pack(rawText, guardText(rawText), { mode: 'guardrail', provider: loaded.provider }, options);
  }
  return pack(rawText, intent, loaded, options);
}

async function foodsFor(query, options) {
  const local = options.foods || [];
  if (!options.searchCatalog) return local;
  try {
    const result = await options.searchCatalog(query);
    if (result?.status === 'ready' && result.foods?.length) {
      const custom = local.filter((food) => food.custom);
      const bundled = local.filter((food) => !food.custom);
      return [...custom, ...result.foods, ...bundled];
    }
  } catch {
    /* The bundled list still matches. */
  }
  return local;
}

function coachContext(options, today) {
  if (options.context) return options.context;
  if (options.state) {
    return buildCoachContext(options.state, {
      today,
      hour: options.hour ?? new Date().getHours(),
    });
  }
  return null;
}

async function pack(rawText, intent, loaded, options) {
  const day = options.day || todayISO();
  const today = options.today || day;
  const context = coachContext(options, today);
  if (intent.kind === 'chat' || intent.kind === 'unclear') {
    const blockedReply = intent.reply && guardText(intent.reply);
    const text = blockedReply ? blockedReply.refusal : intent.reply || coachReply(rawText, context);
    const resolved = {
      day,
      meal: null,
      foods: [],
      workout: null,
      userCalorieEstimate: null,
      intentKind: blockedReply ? 'refuse' : 'chat',
      refusal: blockedReply ? blockedReply.refusal : null,
      confidence: 'high',
      reasons: [],
      savable: false,
      computedCalories: 0,
      mode: loaded.mode,
      provider: loaded.provider || '',
    };
    return {
      rawText,
      intent: blockedReply ? blockedReply : intent,
      resolved,
      summary: {
        text,
        lines: (context?.gaps || []).map((gap) => gap.text),
        note:
          loaded.mode === 'llm'
            ? 'Phrased on the server from the goals and totals on this device.'
            : 'From the goals and totals on this device. No model key needed.',
      },
      mode: loaded.mode,
      provider: loaded.provider || '',
      autoSave: false,
      chat: !blockedReply,
      context,
      matches: { context, reasons: [] },
    };
  }
  const resolved =
    intent.kind === 'refuse'
      ? {
          day,
          meal: null,
          foods: [],
          workout: null,
          userCalorieEstimate: null,
          intentKind: 'refuse',
          refusal: intent.refusal,
          confidence: 'high',
          reasons: [],
          savable: false,
          computedCalories: 0,
        }
      : await resolveIntent(intent, {
          foods: options.foods || [],
          candidatesFor: (query) => foodsFor(query, options),
          exercises: options.exercises || [],
          day,
          hour: options.hour,
          today,
        });
  resolved.mode = loaded.mode;
  resolved.provider = loaded.provider || '';
  const summary = summarize(resolved);
  return {
    rawText,
    intent,
    resolved,
    summary,
    mode: loaded.mode,
    provider: loaded.provider || '',
    autoSave: resolved.confidence === 'high' && resolved.savable,
    chat: false,
    context,
    matches: matchSnapshot(resolved),
  };
}

export function resetEdgeCache() {
  edgeUnavailable = false;
}
