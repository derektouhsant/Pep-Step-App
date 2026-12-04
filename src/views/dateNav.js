import { icons } from '../icons.js';
import { esc, formatPrettyDate } from '../utils.js';

/** Shared day picker used by Diary and Workouts. Tap the label to jump to today. */
export function renderDateNav(iso) {
  return `
    <div class="date-nav" data-date-nav>
      <button class="icon-btn" data-act="date-prev" aria-label="Previous day" style="background:var(--navy)">${icons.chevL}</button>
      <button class="date-label text-btn" data-act="date-today">${esc(formatPrettyDate(iso))}</button>
      <button class="icon-btn" data-act="date-next" aria-label="Next day" style="background:var(--navy)">${icons.chevR}</button>
    </div>
  `;
}
