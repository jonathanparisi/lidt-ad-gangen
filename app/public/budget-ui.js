'use strict';

const budgetIcons = {
  wallet: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M21 10h-5a2 2 0 0 0 0 4h5m-5-2h.01"/>',
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm6 11v-7h6v7"/>',
  wifi: '<path d="M3 8a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0m-3 4h.01"/>',
  shield: '<path d="M12 22s8-4 8-11V6l-8-3-8 3v5c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  briefcase: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 12a22 22 0 0 0 18 0m-9 1v2"/>',
  dumbbell: '<path d="M5 6v12m4-14v16m6-16v16m4-14v12M2 12h3m4 0h6m4 0h3"/>',
  laptop: '<rect x="5" y="4" width="14" height="12" rx="2"/><path d="m5 16-3 3v1h20v-1l-3-3"/>',
  'shopping-cart': '<path d="M2 3h3l2.5 12h11L21 7H6"/><circle cx="8" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  utensils: '<path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18m11 0V3c-3 2-4 5-4 9h4"/>',
  train: '<rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 11h14M12 3v8m-4 7-2 3m10-3 2 3m-9-7h.01m6 0h.01"/>',
  'heart-pulse': '<path d="M12 21 4.8 14C-1 8 6.4 2 12 7c5.6-5 13 1 7.2 7Z"/><path d="M3 12h5l2-3 2 6 2-3h7"/>',
  plane: '<path d="m21 16-8-5V4a1 1 0 0 0-2 0v7l-8 5v2l8-3v4l-2 2h6l-2-2v-4l8 3Z"/>',
  'shopping-bag': '<path d="M5 7h14l2 14H3Zm4 2V6a3 3 0 0 1 6 0v3"/>',
  sparkles: '<path d="M11 3l2.2 5.8L19 11l-5.8 2.2L11 19l-2.2-5.8L3 11l5.8-2.2ZM19 2v4m-2-2h4m-2 13v5m-2.5-2.5h5"/>',
  landmark: '<path d="M3 9h18l-9-5Zm2 3v5m5-5v5m4-5v5m5-5v5M3 20h18"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8"/>',
  shirt: '<path d="m8 4-5 4 3 4 2-1v9h8v-9l2 1 3-4-5-4a4 4 0 0 1-8 0Z"/>',
  'circle-ellipsis': '<circle cx="12" cy="12" r="9"/><path d="M8 12h.01m4 0h.01m4 0h.01"/>',
  'arrow-left-right': '<path d="M4 8h16m-4-4 4 4-4 4m4 4H4m4-4-4 4 4 4"/>',
  'chart-candlestick': '<path d="M6 3v5m0 7v6m6-18v8m0 5v5m6-18v3m0 6v9"/><rect x="4" y="8" width="4" height="7" rx="1"/><rect x="10" y="11" width="4" height="5" rx="1"/><rect x="16" y="6" width="4" height="6" rx="1"/>',
  'hand-coins': '<circle cx="15" cy="7" r="3"/><path d="M3 15h4l3-2h4a2 2 0 0 1 0 4h-3m-8 4h8l7-3 3-3a2 2 0 0 0-3-1l-2 1"/>',
  refresh: '<path d="M20 7a9 9 0 0 0-15-1L3 9m0-5v5h5m-4 8a9 9 0 0 0 15 1l2-3m-5 0h5v5"/>',
};

const budgetIconAliases = {house: 'home', cart: 'shopping-cart', creditcard: 'wallet', car: 'train'};
const foodShops = [
  [/\brema\s*(?:1000|1[. ]?000)?\b/i, 'REMA 1000', 'R', 'rema'],
  [/\bnetto\b/i, 'Netto', 'N', 'netto'],
  [/\blidl\b/i, 'Lidl', 'L', 'lidl'],
  [/\b(?:365discount|coop\s*365|365\s+discount)\b/i, '365discount', '365', 'discount'],
  [/\bsuperbrugsen\b/i, 'SuperBrugsen', 'SB', 'brugsen'],
  [/\b(?:dagli.?brugsen|brugsen)\b/i, 'Brugsen', 'B', 'brugsen'],
  [/\bf(?:ø|o|oe)tex\b/i, 'føtex', 'f', 'foetex'],
  [/\bbilka\b/i, 'Bilka', 'B', 'bilka'],
  [/\bmeny\b/i, 'MENY', 'M', 'meny'],
  [/\bspar\b/i, 'SPAR', 'S', 'meny'],
  [/\bmin\s*k[øo]bmand\b/i, 'Min Købmand', 'MK', 'foetex'],
  [/\bnemlig(?:\.com)?\b/i, 'nemlig.com', 'n', 'nemlig'],
  [/\bwolt\b/i, 'Wolt', 'W', 'foetex'],
  [/\bjust\s*eat\b/i, 'Just Eat', 'JE', 'nemlig'],
];

const budgetMoney = new Intl.NumberFormat('da-DK', {maximumFractionDigits: 2});
const budgetMonthLabel = new Intl.DateTimeFormat('da-DK', {month: 'long', year: 'numeric'});

function budgetGlyph(icon, fallback = 'wallet') {
  const key = Object.prototype.hasOwnProperty.call(budgetIconAliases, icon) ? budgetIconAliases[icon] : icon;
  if (Object.prototype.hasOwnProperty.call(budgetIcons, key)) return `<svg viewBox="0 0 24 24" aria-hidden="true">${budgetIcons[key]}</svg>`;
  if (/\p{Extended_Pictographic}/u.test(icon || '')) return esc(icon);
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${budgetIcons[fallback]}</svg>`;
}

function budgetCategoryIcon(row) {
  const fallback = row.name.toLowerCase() === 'dagligvarer' ? 'shopping-cart' : row.name.toLowerCase() === 'mad ude' ? 'utensils' : 'wallet';
  const color = /^#[\da-f]{6}$/i.test(row.color) ? ` style="--budget-icon:${row.color}"` : '';
  return `<span class="budget-icon" aria-hidden="true"${color}>${budgetGlyph(row.icon, fallback)}</span>`;
}

function budgetAmount(amount) {
  return `${budgetMoney.format(amount)}&nbsp;kr.`;
}

function budgetCents(amount) {
  return Math.round(amount * 100);
}

function budgetProgress(spent, planned, warnOver = true) {
  const ratio = Math.max(0, Math.min(100, spent / planned * 100));
  const tone = warnOver && spent > planned ? ' over' : '';
  return `<div class="budget-meter${tone}" aria-hidden="true"><span style="width:${ratio}%"></span></div>`;
}

function budgetHero(rows) {
  const planned = rows.reduce((total, row) => total + budgetCents(row.budget), 0);
  const spent = rows.reduce((total, row) => total + budgetCents(row.spent), 0);
  const difference = planned - spent;
  const overCount = rows.filter(row => budgetCents(row.spent) > budgetCents(row.budget)).length;
  if (!planned) return `<section class="budget-hero"><h2>Intet udgiftsbudget denne måned</h2></section>`;
  return `<section class="budget-hero" aria-label="Samlet udgiftsbudget">
    <div class="budget-hero-top"><div><h2>${difference < 0 ? 'Over budget i alt' : difference === 0 ? 'Budgettet er brugt' : 'Tilbage på budgetposterne'}</h2>
      <strong class="budget-big-number">${budgetAmount(Math.abs(difference) / 100)}</strong></div>
      ${overCount ? `<span class="budget-hero-status">${overCount} ${overCount === 1 ? 'post' : 'poster'} over budget</span>` : ''}
    </div>
    ${budgetProgress(spent, planned)}
    <dl class="budget-hero-totals"><div><dt>Brugt på budgetposter</dt><dd>${budgetAmount(spent / 100)}</dd></div><div><dt>Budget i alt</dt><dd>${budgetAmount(planned / 100)}</dd></div></dl>
  </section>`;
}

function budgetRow(row) {
  const actual = budgetCents(row.spent);
  const planned = budgetCents(row.budget);
  const difference = planned - actual;
  const transfer = row.group === 'transfer';
  const balance = difference === 0 ? (transfer ? 'Som planlagt' : 'Budget brugt') : `${budgetAmount(Math.abs(difference) / 100)} ${transfer ? (difference > 0 ? 'mindre overført' : 'mere overført') : (difference > 0 ? 'tilbage' : 'over budget')}`;
  return `<li class="budget-row">
    ${budgetCategoryIcon(row)}
    <div class="budget-row-body"><div class="budget-row-title"><h3>${esc(row.name)}</h3><strong>${budgetAmount(actual / 100)}</strong></div>
      ${planned > 0 ? `<div class="budget-row-meta"><span>af ${budgetAmount(planned / 100)}</span><span class="budget-balance${!transfer && difference < 0 ? ' over' : ''}">${balance}</span></div>
      ${budgetProgress(actual, planned, !transfer)}` : ''}
    </div>
  </li>`;
}

function budgetGroup(title, rows) {
  if (!rows.length) return '';
  return `<section class="card budget-group"><h2>${title}</h2><ul>${rows.map(budgetRow).join('')}</ul></section>`;
}

function budgetOtherExpenses(rows) {
  if (!rows.length) return '';
  const total = rows.reduce((sum, row) => sum + budgetCents(row.spent), 0);
  return `<details class="card budget-group budget-expand" id="budget-outside"><summary><span>Forbrug uden budget</span><strong>${budgetAmount(total / 100)}</strong></summary><ul>${rows.map(budgetRow).join('')}</ul></details>`;
}

function foodTransactionRow(transaction) {
  const shop = foodShops.find(([pattern]) => pattern.test(transaction.description));
  const icon = shop ? `<span class="budget-icon shop-mark shop-${shop[3]}" aria-hidden="true">${shop[2]}</span>` : budgetCategoryIcon({name: transaction.category});
  return `<li class="budget-transaction">${icon}<div><strong${shop ? ` title="${esc(transaction.description)}"` : ''}>${esc(shop?.[1] || transaction.description)}</strong><small>${esc(shortDate(transaction.date))} · ${esc(transaction.category)}</small></div><span>${budgetAmount(transaction.amount)}</span></li>`;
}

function budgetRecentFood() {
  const source = connections?.finance;
  const transactions = source?.data?.transactions || [];
  return `<section class="card budget-group budget-recent">
    <h2>Seneste madkøb</h2>
    ${source?.configured === false ? '<p class="budget-note">Tilslut et API med dine posteringer.</p>' : transactions.length ? `<ul>${transactions.slice(0, 6).map(foodTransactionRow).join('')}</ul>
    ${transactions.length > 6 ? `<details class="budget-expand" id="budget-more-food"><summary>Flere posteringer</summary><ul>${transactions.slice(6).map(foodTransactionRow).join('')}</ul></details>` : ''}` : `<p class="budget-note">${source?.data ? 'Ingen madposteringer registreret.' : source ? 'Madposteringerne kunne ikke hentes.' : 'Henter madposteringer…'}</p>`}
    ${source?.stale && transactions.length ? '<p class="budget-note">Viser de senest hentede madposteringer.</p>' : ''}
  </section>`;
}

function budgetViewHTML() {
  const month = today().slice(0, 7);
  const data = budgetSource?.data?.month === month ? budgetSource.data : null;
  const rows = data?.categories || [];
  const expenses = rows.filter(row => row.group !== 'transfer');
  const planned = expenses.filter(row => row.budget > 0);
  const unplanned = expenses.filter(row => row.budget === null);
  const unavailable = budgetSource?.configured === false ? '<h2>Tilslut et budget-API</h2><p>Angiv dit API i appens konfiguration for at vise budgettet.</p>'
    : budgetSource ? '<h2>Budgettet kunne ikke hentes</h2><p>Prøv at opdatere forbindelsen til dit budget-API.</p>'
    : '<h2>Henter månedens budget…</h2>';
  return `<div class="budget-view">
    <div class="budget-heading"><div><h1 tabindex="-1">Økonomi</h1><p>${esc(budgetMonthLabel.format(dateFrom(month + '-01')))}</p></div>
      <button type="button" class="secondary budget-refresh" data-refresh-budget>${budgetGlyph('refresh')}<span>Opdatér budget</span></button>
    </div>
    ${data ? budgetHero(planned) : `<section class="card budget-empty" role="status">${unavailable}</section>`}
    ${data ? `<p class="budget-source ${budgetSource.stale ? 'budget-source-stale' : ''}">${budgetSource.stale ? 'Viser senest hentede budget · ' : 'Opdateret '}${esc(integrationStamp(budgetSource.fetchedAt))}</p>` : ''}
    <div class="budget-columns">${rows.length ? `<div class="budget-groups">
      ${budgetGroup('Variable udgifter', planned.filter(row => row.group === 'variable'))}
      ${budgetGroup('Faste udgifter', planned.filter(row => row.group === 'fixed'))}
      ${budgetOtherExpenses(unplanned)}
      ${budgetGroup('Opsparing og overførsler', rows.filter(row => row.group === 'transfer'))}
    </div>` : ''}<aside class="budget-food">${budgetRecentFood()}
      <details class="card budget-group budget-expand" id="budget-food-history"><summary>Madhistorik</summary>${spendingViewHTML()}</details>
    </aside></div>
  </div>`;
}
