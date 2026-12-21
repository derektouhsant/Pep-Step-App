import { esc } from '../utils.js';
import { speechSupport } from '../ai/voice.js';
import { renderAlcoholWarning, resolvedHasAlcohol } from './alcoholWarning.js';

function bubble(message) {
  if (message.role === 'user') {
    return `<div class="ai-msg user"><p>${esc(message.text)}</p></div>`;
  }
  const lines = (message.detail || []).map((line) => `<li>${esc(line)}</li>`).join('');
  const check = message.status === 'check' && message.resolved;
  const saved = message.status === 'saved' && message.undo;
  return `
    <div class="ai-msg assistant">
      <p>${esc(message.text)}</p>
      ${lines ? `<ul class="ai-lines">${lines}</ul>` : ''}
      ${resolvedHasAlcohol(message.resolved) ? renderAlcoholWarning({ alcohol: true }) : ''}
      ${check ? confirmCard(message) : ''}
      ${saved ? `<button type="button" class="text-btn" data-act="ai-undo" data-id="${esc(message.id)}">Undo</button>` : ''}
      ${message.note ? `<p class="ai-note">${esc(message.note)}</p>` : ''}
    </div>
  `;
}

function foodEditor(food, index) {
  if (!food.include || !food.match) {
    return `<p class="ai-flag">${esc(food.query)} is not in the catalog, so it will not be saved.</p>`;
  }
  const flag = food.match.source === 'model-estimate' ? 'Estimated. Not from the catalog.' : '';
  return `
    <label class="ai-edit">
      <span>${esc(food.match.name)}</span>
      <input data-act="ai-food-servings" data-index="${index}" inputmode="decimal" value="${esc(food.servings)}" aria-label="Servings of ${esc(food.match.name)}" />
    </label>
    ${flag ? `<p class="ai-flag">${flag}</p>` : ''}
  `;
}

function exerciseEditor(exercise, index) {
  if (!exercise.include || !exercise.match) {
    return `<p class="ai-flag">${esc(exercise.query)} is not in the exercise list, so it will not be saved.</p>`;
  }
  return `
    <div class="ai-edit-ex">
      <span>${esc(exercise.match.name)}</span>
      <label>Sets <input data-act="ai-ex-sets" data-index="${index}" inputmode="numeric" value="${esc(exercise.sets ?? '')}" /></label>
      <label>Reps <input data-act="ai-ex-reps" data-index="${index}" inputmode="decimal" value="${esc(exercise.reps ?? '')}" /></label>
      <label>${exercise.unit === 'kg' ? 'Kg' : 'Lb'} <input data-act="ai-ex-weight" data-index="${index}" inputmode="decimal" value="${esc(exercise.weight ?? '')}" /></label>
    </div>
  `;
}

function confirmCard(message) {
  const resolved = message.resolved;
  if (message.editing) {
    const foods = (resolved.foods || []).map(foodEditor).join('');
    const exercises = (resolved.workout?.exercises || []).map(exerciseEditor).join('');
    return `
      <div class="ai-card">
        ${foods}
        ${exercises}
        <button type="button" class="primary-btn" data-act="ai-confirm" data-id="${esc(message.id)}">Save</button>
      </div>
    `;
  }
  return `
    <div class="ai-card">
      <div class="ai-actions">
        <button type="button" class="primary-btn" data-act="ai-confirm" data-id="${esc(message.id)}">Confirm</button>
        <button type="button" class="text-btn" data-act="ai-edit" data-id="${esc(message.id)}">Edit</button>
      </div>
    </div>
  `;
}

export function renderChatSheet(sheet) {
  const messages = (sheet.messages || []).map(bubble).join('');
  const listening = sheet.listening ? ' on' : '';
  const voiceHint = speechSupport()
    ? 'Voice uses this browser. The iPhone and Android apps will use on-device speech recognition.'
    : 'Voice needs Chrome for this preview. Type instead. The installed apps will use on-device speech recognition.';
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet ai-sheet" data-stop>
        <div class="grab"></div>
        <div class="row">
          <h3 style="margin:0;color:var(--navy)">Log it</h3>
          <button type="button" class="text-btn" data-act="close-sheet">Close</button>
        </div>
        <p class="muted ai-lead">Meals and movement, in a sentence. Longevity is movement.</p>
        <div class="ai-log" data-ai-log>
          ${messages || '<p class="muted">Try “two eggs, toast with butter and a latte, about 500 calories” or “did chest: bench 3x8 at 185”.</p>'}
          ${sheet.busy ? '<p class="ai-msg assistant"><p>Reading that…</p></p>' : ''}
        </div>
        <div class="ai-composer">
          <textarea id="ai-draft" data-act="ai-draft" data-keep="ai-draft" rows="2" placeholder="What did you eat or train?" ${sheet.busy ? 'disabled' : ''}>${esc(sheet.draft || '')}</textarea>
          <button type="button" class="ai-mic${listening}" data-act="ai-mic" aria-label="${sheet.listening ? 'Stop voice' : 'Speak'}" aria-pressed="${sheet.listening ? 'true' : 'false'}" ${sheet.busy ? 'disabled' : ''}>Mic</button>
          <button type="button" class="ai-send" data-act="ai-send" ${sheet.busy ? 'disabled' : ''}>Send</button>
        </div>
        <p class="ai-note">${esc(voiceHint)}</p>
      </div>
    </div>
  `;
}
