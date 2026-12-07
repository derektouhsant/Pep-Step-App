const KEY = 'pepstep:ai-chat';

function store() {
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

/** Today's thread only. A new day starts a new conversation. */
export function loadChat(day) {
  const box = store();
  if (!box) return [];
  try {
    const raw = JSON.parse(box.getItem(KEY) || 'null');
    if (!raw || raw.day !== day || !Array.isArray(raw.messages)) return [];
    return raw.messages;
  } catch {
    return [];
  }
}

export function saveChat(day, messages) {
  const box = store();
  if (!box || !day) return;
  try {
    box.setItem(KEY, JSON.stringify({ day, messages: messages || [] }));
  } catch {
    /* The diary save still stands. */
  }
}

export function clearChat() {
  const box = store();
  if (!box) return;
  try {
    box.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
