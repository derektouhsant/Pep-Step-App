import { esc } from '../utils.js';
import { CATEGORIES, formatNutrientAmount } from '../data/nutrients.js';
import { dayMicroReport, nutrientDetail, rangeBarModel } from '../micros.js';
import { renderDateNav } from './dateNav.js';

const RING = 2 * Math.PI * 18;

function ring(score, label, act, id) {
  const pct = Math.max(0, Math.min(100, Number(score) || 0));
  const offset = RING * (1 - pct / 100);
  const tone = pct >= 100 ? 'met' : pct >= 70 ? 'mid' : 'low';
  return `
    <button type="button" class="micro-ring ${tone}" data-act="${esc(act)}" ${id ? `data-id="${esc(id)}"` : ''} aria-label="${esc(label)} ${Math.round(pct)} percent">
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle class="micro-ring-bg" cx="22" cy="22" r="18"></circle>
        <circle class="micro-ring-fg" cx="22" cy="22" r="18" stroke-dasharray="${RING.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
      </svg>
      <span class="micro-ring-num">${Math.round(pct)}%</span>
      <span class="micro-ring-label">${esc(label)}</span>
    </button>
  `;
}

function barRow(nutrient) {
  const pct = Math.max(0, Math.min(100, nutrient.pct));
  const width = nutrient.status === 'over' ? 100 : pct;
  return `
    <button type="button" class="micro-bar" data-act="open-nutrient" data-id="${esc(nutrient.id)}">
      <div class="micro-bar-top">
        <span>${esc(nutrient.name)}</span>
        <span class="micro-bar-amt">${esc(nutrient.display)} ${esc(nutrient.unit)}</span>
        <span class="micro-bar-pct ${nutrient.status}">${Math.round(nutrient.pct)}%</span>
      </div>
      <div class="micro-track">
        <div class="micro-fill ${nutrient.status}" style="width:${width}%"></div>
      </div>
    </button>
  `;
}

function gauge(item) {
  const start = -90;
  const end = 90;
  const optStart = start + (item.min / item.scale) * 180;
  const optEnd = start + (Math.min(item.scale, item.max) / item.scale) * 180;
  const needle = item.needle ? item.angle : 0;
  return `
    <div class="gauge ${item.zone}">
      <svg viewBox="0 0 120 78" aria-hidden="true">
        <path class="gauge-track" d="M16 64 A44 44 0 0 1 104 64"></path>
        <path class="gauge-opt" d="${arcPath(60, 64, 44, optStart, optEnd)}"></path>
        <line class="gauge-needle" x1="60" y1="64" x2="60" y2="28" transform="rotate(${needle} 60 64)"></line>
        <circle class="gauge-hub" cx="60" cy="64" r="4"></circle>
      </svg>
      <div class="gauge-value">${item.ok ? esc(item.display) : '—'}</div>
      <div class="gauge-label">${esc(item.label)}</div>
      <div class="gauge-note">${item.ok ? `Optimal ${item.min}–${item.max} : 1` : 'Log foods to calculate'}</div>
    </div>
  `;
}

function polar(cx, cy, r, angle) {
  const rad = ((angle - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function arcPath(cx, cy, r, startAngle, endAngle) {
  const start = polar(cx, cy, r, startAngle);
  const end = polar(cx, cy, r, endAngle);
  const large = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start[0].toFixed(2)} ${start[1].toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end[0].toFixed(2)} ${end[1].toFixed(2)}`;
}

export function renderMicroEntryCard() {
  return `
    <section class="card micro-entry">
      <div class="row">
        <div>
          <div class="tiny">Micronutrients</div>
          <div class="meal-title">Daily report</div>
        </div>
        <button type="button" class="steel-btn" data-act="open-micro-report">Open</button>
      </div>
      <p class="muted" style="margin:8px 0 0">Vitamins, minerals, fiber, and balance ratios for training and longevity.</p>
    </section>
  `;
}

export function renderMicroReport(state, ui, day) {
  const report = dayMicroReport(day, state);
  const groups = CATEGORIES.map((category) => {
    const rows = report.nutrients.filter((item) => item.category === category.id);
    return `
      <section class="card">
        <div class="tiny">${esc(category.name)}</div>
        ${rows.map(barRow).join('')}
      </section>
    `;
  }).join('');

  return `
    <div data-date-swipe>
      ${renderDateNav(ui.date)}
      <div class="row" style="margin-bottom:12px">
        <button type="button" class="text-btn" data-act="close-micro-report">Back to diary</button>
        <button type="button" class="text-btn" data-act="edit-highlighted">Edit highlights</button>
      </div>
      <section class="card">
        <div class="tiny">Daily micronutrient report</div>
        <h2 class="micro-title">Nutrient targets</h2>
        <p class="muted">Compared with adult reference intakes for movement, recovery, and nutrition awareness. Estimates only, not medical advice.</p>
        <div class="micro-score-row">
          ${report.scores.map((group) => ring(group.score, group.name, 'noop')).join('')}
        </div>
      </section>
      <section class="card">
        <div class="row">
          <div class="tiny">Highlighted nutrients</div>
        </div>
        <div class="micro-score-row highlights">
          ${report.highlighted.map((item) => ring(Math.min(100, item.pct), item.short, 'open-nutrient', item.id)).join('')}
        </div>
      </section>
      ${groups}
      <section class="card" id="nutrient-balance">
        <div class="tiny">Nutrient balance</div>
        <h2 class="micro-title">Ratio gauges</h2>
        <p class="muted">Awareness ranges used by athletes and longevity-minded eaters. Green marks the usual optimal band.</p>
        <div class="gauge-grid">
          ${report.gauges.map((item) => gauge(item)).join('')}
        </div>
      </section>
    </div>
  `;
}

export function renderNutrientSheet(state, day, nutrientId, draft = {}) {
  const detail = nutrientDetail(day, state, nutrientId);
  const nutrient = detail.nutrient;
  const target = nutrient.target;
  const range = rangeBarModel(nutrient.consumed, target);
  const customOn = Boolean(draft.custom ?? target.custom);
  const minVal = draft.min ?? (customOn ? target.min : target.driMin);
  const maxVal = draft.max ?? (customOn ? target.max ?? '' : target.driMax ?? '');
  const sources = detail.sources.length
    ? detail.sources
        .map(
          (row) => `
        <div class="source-row">
          <div>
            <div class="food-name">${esc(row.name)}</div>
            <div class="food-meta">${esc(row.meal)}</div>
          </div>
          <div class="source-amt">
            <strong>${esc(formatNutrientAmount(nutrient.id, row.amount))} ${esc(nutrient.unit)}</strong>
            <span>${Math.round(row.pct)}%</span>
          </div>
        </div>`
        )
        .join('')
    : `<p class="empty-meal">No logged foods contributed this nutrient today.</p>`;

  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet micro-sheet" data-stop>
        <div class="grab"></div>
        <div class="row">
          <h3 class="micro-title" style="margin:0">${esc(nutrient.name)}</h3>
          <button type="button" class="text-btn" data-act="close-sheet">Close</button>
        </div>
        <p class="muted">Intake compared with adult reference intakes for your profile. Awareness only, not medical advice.</p>
        <div class="range-bar" aria-hidden="true">
          <div class="range-fill" style="width:${range.consumedPct}%"></div>
          <span class="range-mark min" style="left:${range.minPct}%">Min</span>
          ${range.maxPct != null ? `<span class="range-mark max" style="left:${range.maxPct}%">Max</span>` : ''}
          <span class="range-now" style="left:${range.consumedPct}%"></span>
        </div>
        <div class="range-legend">
          <span>0</span>
          <span>Daily target ${esc(formatNutrientAmount(nutrient.id, target.min))} ${esc(nutrient.unit)}</span>
          <span>${target.max != null ? `Max ${esc(formatNutrientAmount(nutrient.id, target.max))} ${esc(nutrient.unit)}` : 'No max set'}</span>
        </div>
        <div class="micro-stats">
          <div><span>Consumed</span><strong>${esc(formatNutrientAmount(nutrient.id, nutrient.consumed))} ${esc(nutrient.unit)}</strong></div>
          <div><span>Daily target</span><strong>${esc(formatNutrientAmount(nutrient.id, target.min))} ${esc(nutrient.unit)}</strong></div>
          <div><span>Max threshold</span><strong>${target.max != null ? `${esc(formatNutrientAmount(nutrient.id, target.max))} ${esc(nutrient.unit)}` : '—'}</strong></div>
        </div>
        <label class="toggle-row">
          <span>Use custom targets</span>
          <input type="checkbox" data-act="toggle-custom-target" data-id="${esc(nutrient.id)}" ${customOn ? 'checked' : ''} />
        </label>
        <div class="macro-inputs">
          <div class="field">
            <label for="micro-min">Daily target (${esc(nutrient.unit)})</label>
            <input id="micro-min" data-keep="micro-min" data-act="micro-target-field" inputmode="decimal" value="${esc(minVal)}" ${customOn ? '' : 'disabled'} />
          </div>
          <div class="field">
            <label for="micro-max">Max target (${esc(nutrient.unit)})</label>
            <input id="micro-max" data-keep="micro-max" data-act="micro-target-field" inputmode="decimal" value="${esc(maxVal)}" ${customOn ? '' : 'disabled'} />
          </div>
        </div>
        <button type="button" class="primary-btn" data-act="save-micro-target" data-id="${esc(nutrient.id)}">Save targets</button>
        <div class="tiny" style="margin-top:16px">Top sources today</div>
        ${sources}
      </div>
    </div>
  `;
}

export function renderHighlightSheet(state) {
  const reportPrefs = state.microPrefs || {};
  const selected = new Set(reportPrefs.highlighted || []);
  const chips = CATEGORIES.map((category) => {
    const items = (dayMicroReport({ meals: {} }, state).nutrients || []).filter((n) => n.category === category.id);
    return `
      <div class="tiny" style="margin-top:12px">${esc(category.name)}</div>
      <div class="highlight-grid">
        ${items
          .map(
            (item) => `
          <button type="button" class="part-chip ${selected.has(item.id) ? 'on' : ''}" data-act="toggle-highlight" data-id="${esc(item.id)}">${esc(item.short)}</button>`
          )
          .join('')}
      </div>
    `;
  }).join('');
  return `
    <div class="overlay" data-act="close-sheet">
      <div class="sheet" data-stop>
        <div class="grab"></div>
        <div class="row">
          <h3 class="micro-title" style="margin:0">Highlighted nutrients</h3>
          <button type="button" class="text-btn" data-act="close-sheet">Done</button>
        </div>
        <p class="muted">Pick 4 to 8 nutrients to pin on the daily report.</p>
        ${chips}
      </div>
    </div>
  `;
}
