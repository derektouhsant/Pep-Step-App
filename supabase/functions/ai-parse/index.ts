// Chat-to-log parser. The model returns intent and quantities only.
// Calories and macros are filled later from the PepStep food catalog.
// Set the secret in Supabase, not in the app:
//   AI_PROVIDER=openai|anthropic|google   (default openai)
//   AI_API_KEY=...                        (or OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY)
//   AI_MODEL=...                          (optional override)

const REFUSAL =
  "PepStep logs meals and movement for longevity and function. It doesn't cover medication, peptides, or dosing, and it doesn't compare weight-loss drugs or make medical claims. Tell me what you ate or how you trained.";

const SYSTEM = `You are PepStep's coach for longevity, movement, and function. Reply with JSON only. Tone is supportive and never shaming. Talk about sustainable load, not punishment.

Each turn is one of:
- log_food (kind "food") when they describe eating. Put a short searchable food name in foods[].query, such as "eggs" or "latte", and the count in quantity. Leave estimate null unless no generic catalog name would find the food. Do not invent nutrition for a named food. The app fills calories from its catalog.
- log_workout (kind "workout") when they describe training. "3x8 at 185" means 3 sets, 8 reps, and 185. "at 60s" next to a dumbbell means 60 pounds, not 60 seconds. Leave sets, reps, and weight null when they were not said.
- both when one message has food and a workout.
- chat (kind "chat") for anything else, including "how am I doing today?", "what am I missing?", and goal reminders. Write reply using ONLY the numbers in the context object. Do not change those numbers. Point out gaps such as protein still short or a planned session not logged. Congratulate when context.status is "hit". Set foods to [] and workout to null.
- refuse (kind "refuse") for GLP-1 or other weight-loss drugs, peptides, hormones, medication dosing (semaglutide, tirzepatide, retatrutide, Ozempic, Wegovy, Mounjaro, BPC-157, and similar), comparing those drugs, or medical, diagnosis, or treatment claims. The refusal string must be exactly: ${REFUSAL}

Set intent to log_food, log_workout, both, chat, or refuse. reply is the coach sentence for chat, otherwise null.`;

const DRUG =
  /\b(semaglutide|tirzepatide|retatrutide|liraglutide|dulaglutide|ozempic|wegovy|mounjaro|zepbound|rybelsus|saxenda|trulicity|glp-?1|peptides?|bpc-?157|tb-?500|ipamorelin|cjc-?1295|tesamorelin|sermorelin|melanotan|pt-?141|bacteriostatic|reconstitut(?:e|ion|ing)|human growth hormone|\bhgh\b)\b/i;
const DOSING = /\b(dosage|dosing|how (?:many|much) (?:mg|mcg|iu|units?)|what (?:dose|dosage)|inject(?:ion|ing)?)\b/i;
const MEDICAL =
  /\b(cures?|treats?|diagnos(?:e|is|ing)|prescri(?:be|ption))\b[^.]{0,48}\b(diabetes|cancer|obesity|disease|depression|pain|illness)\b/i;
const COMPARE =
  /\b(ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|retatrutide).{0,48}\b(vs\.?|versus|better than)\b|\b(vs\.?|versus|better)\b.{0,48}\b(ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|weight-?loss drug)/i;
const WEIGHT_DRUG = /\bweight-?loss (?:drugs?|medications?|shots?|injections?)\b/i;

const ESTIMATE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    calories: { type: ['number', 'null'] },
    protein: { type: ['number', 'null'] },
    carbs: { type: ['number', 'null'] },
    fat: { type: ['number', 'null'] },
    fiber: { type: ['number', 'null'] },
    sugar: { type: ['number', 'null'] },
  },
  required: ['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar'],
};

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { type: 'string', enum: ['food', 'workout', 'both', 'chat', 'refuse', 'unclear'] },
    intent: { type: 'string', enum: ['log_food', 'log_workout', 'both', 'chat', 'refuse'] },
    reply: { type: ['string', 'null'] },
    refusal: { type: ['string', 'null'] },
    meal: { type: ['string', 'null'], enum: ['breakfast', 'lunch', 'dinner', 'snacks', null] },
    dayOffset: { type: 'integer', enum: [-1, 0, 1] },
    userCalorieEstimate: { type: ['number', 'null'] },
    foods: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string' },
          quantity: { type: ['number', 'null'] },
          unit: { type: ['string', 'null'] },
          ambiguousQuantity: { type: 'boolean' },
          estimate: { anyOf: [ESTIMATE, { type: 'null' }] },
        },
        required: ['query', 'quantity', 'unit', 'ambiguousQuantity', 'estimate'],
      },
    },
    workout: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string' },
            durationMinutes: { type: ['number', 'null'] },
            exercises: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  query: { type: 'string' },
                  sets: { type: ['number', 'null'] },
                  reps: { type: ['number', 'null'] },
                  weight: { type: ['number', 'null'] },
                  unit: { type: ['string', 'null'] },
                  ambiguousQuantity: { type: 'boolean' },
                },
                required: ['query', 'sets', 'reps', 'weight', 'unit', 'ambiguousQuantity'],
              },
            },
          },
          required: ['name', 'durationMinutes', 'exercises'],
        },
      ],
    },
  },
  required: ['kind', 'intent', 'reply', 'refusal', 'meal', 'dayOffset', 'userCalorieEstimate', 'foods', 'workout'],
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function refusalIntent() {
  return {
    kind: 'refuse',
    intent: 'refuse',
    reply: null,
    refusal: REFUSAL,
    meal: null,
    dayOffset: 0,
    userCalorieEstimate: null,
    foods: [],
    workout: null,
  };
}

function blocked(text: string) {
  return DRUG.test(text) || DOSING.test(text) || MEDICAL.test(text) || COMPARE.test(text) || WEIGHT_DRUG.test(text);
}

function userIdFromAuth(header: string | null) {
  if (!header) return null;
  const token = header.replace(/^Bearer\s+/i, '').trim();
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/');
    const jsonText = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
    const payload = JSON.parse(jsonText);
    if (payload.role !== 'authenticated' || typeof payload.sub !== 'string' || !payload.sub) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

function providerName() {
  return (Deno.env.get('AI_PROVIDER') || 'openai').toLowerCase();
}

function apiKey(provider: string) {
  const generic = Deno.env.get('AI_API_KEY') || '';
  if (provider === 'anthropic') return Deno.env.get('ANTHROPIC_API_KEY') || generic;
  if (provider === 'google') return Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY') || generic;
  return Deno.env.get('OPENAI_API_KEY') || generic;
}

async function callOpenAI(text: string, key: string) {
  const model = Deno.env.get('AI_MODEL') || 'gpt-4o-mini';
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: text },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'pepstep_log_intent', strict: true, schema: SCHEMA } },
    }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error?.message || 'OpenAI request failed');
  return JSON.parse(payload.choices?.[0]?.message?.content || '{}');
}

async function callAnthropic(text: string, key: string) {
  const model = Deno.env.get('AI_MODEL') || 'claude-haiku-4-5';
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 900,
      temperature: 0,
      system: SYSTEM,
      tools: [{ name: 'record_intent', description: 'Record the parsed meal or workout.', input_schema: SCHEMA }],
      tool_choice: { type: 'tool', name: 'record_intent' },
      messages: [{ role: 'user', content: text }],
    }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error?.message || 'Anthropic request failed');
  const tool = (payload.content || []).find((block: { type?: string }) => block.type === 'tool_use');
  if (!tool?.input) throw new Error('Anthropic returned no tool call');
  return tool.input;
}

async function callGoogle(text: string, key: string) {
  const model = Deno.env.get('AI_MODEL') || 'gemini-2.5-flash';
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    }
  );
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error?.message || 'Gemini request failed');
  const textOut = payload.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('') || '';
  return JSON.parse(textOut);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, code: 'method' }, 405);

  const userId = userIdFromAuth(req.headers.get('Authorization'));
  if (!userId) return json({ ok: false, code: 'signed_out' }, 401);

  let text = '';
  let modelInput = '';
  try {
    const body = await req.json();
    text = String(body?.text || '').trim().slice(0, 2000);
    const history = Array.isArray(body?.history) ? body.history.slice(-8) : [];
    const context = body?.context && typeof body.context === 'object' ? body.context : null;
    modelInput = JSON.stringify({ message: text, context, history }).slice(0, 12000);
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }
  if (!text) return json({ ok: false, code: 'empty' }, 400);

  if (blocked(text)) {
    return json({ ok: true, mode: 'guardrail', provider: 'guardrail', intent: refusalIntent() });
  }

  const provider = providerName();
  const key = apiKey(provider);
  if (!key) return json({ ok: false, code: 'no_key', mode: 'unconfigured' });

  try {
    const intent =
      provider === 'anthropic'
        ? await callAnthropic(modelInput, key)
        : provider === 'google'
          ? await callGoogle(modelInput, key)
          : await callOpenAI(modelInput, key);
    if (blocked(JSON.stringify(intent))) {
      return json({ ok: true, mode: 'guardrail', provider, intent: refusalIntent() });
    }
    return json({ ok: true, mode: 'llm', provider, intent });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Parser failed';
    return json({ ok: false, code: 'provider_error', message: message.slice(0, 180) }, 502);
  }
});
