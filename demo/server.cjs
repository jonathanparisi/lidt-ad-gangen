'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const publicRoot = path.resolve(__dirname, '../app/public');
const port = 8787;
const now = new Date();
const stamp = now.toISOString();
const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Copenhagen'}).format(now);
const month = today.slice(0, 7);

function shift(date, days) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const monday = shift(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
const agenda = [
  [0, '09:00', '10:00', 'Ugestart', 'Arbejde'],
  [0, '13:00', '14:00', 'Gennemgå skitser', 'Projekter'],
  [1, '10:00', '11:00', 'Aflever biblioteksbøger', 'Privat'],
  [1, '18:30', '20:00', 'Aftensmad med venner', 'Fælles'],
  [2, '08:30', '09:30', 'Morgentræning', 'Privat'],
  [2, '13:00', '14:30', 'Workshop', 'Arbejde'],
  [3, '10:00', '11:30', 'Arbejde på udstilling', 'Projekter'],
  [3, '16:00', '17:00', 'Planlæg weekendtur', 'Fælles'],
  [4, '09:30', '10:30', 'Ugens opfølgning', 'Arbejde'],
  [4, '14:00', '15:30', 'Afhent udstyr', 'Projekter'],
  [5, '11:00', '12:30', 'Besøg på museum', 'Lidt'],
];

const events = agenda.map(([offset, time, end, title, calendar], index) => {
  const date = shift(monday, offset);
  return {
    id: 'demo-event-' + index, title, calendar, date, time, end, external: false,
    allDay: false, location: '', place: '', until: '', concerns: [],
  };
});

const futureEvent = {id: 'demo-appointment', title: 'Aflever udstyr på værkstedet',
  calendar: 'Lidt', date: shift(today, 1), time: '15:30', end: '16:15',
  place: 'Værkstedet', leave: '15:05', travel: 15, concerns: []};
events.push(futureEvent);

function record(id, kind, day, payload) {
  return {id, kind, day, payload, updated: Math.floor(now.getTime() / 1000)};
}

const tasks = [
  {id: 'demo-task-1', title: 'Pak ting til værkstedet', time: '', done: false},
  {id: 'demo-task-2', title: 'Send oplæg til læsegruppen', time: '', done: false},
  {id: 'demo-task-3', title: 'Booking af øvelokale', time: '', done: false,
    waitingFor: 'Svar fra kulturhuset', waitingSince: shift(today, -2)},
  {id: 'demo-task-4', title: 'Vand planterne', time: '', done: true},
];
const demoNudge = {message: 'Tag én ting ad gangen. Pak til værkstedet, så er det klar til i morgen.',
  focus: tasks[0].title, created: Math.floor(now.getTime() / 1000), hash: 'demo-coach'};
const localEvents = events.filter(event => event.calendar === 'Lidt' || event === futureEvent);
const records = [
  ...localEvents.map(event => record(event.id, 'event', event.date, event)),
  record('day-' + today, 'day', today, {tasks}),
  record('nudge-' + today, 'nudge', today, demoNudge),
  record('settings', 'settings', '', {notifications: false}),
];

function calendarInstant(date, time) {
  const utcGuess = new Date(date + 'T' + time + ':00Z');
  const zone = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Copenhagen', timeZoneName: 'longOffset',
  }).formatToParts(utcGuess).find(part => part.type === 'timeZoneName').value;
  return date + 'T' + time + ':00' + zone.replace('GMT', '');
}

const externalEvents = events.filter(event => !localEvents.includes(event)).map(event => ({
  ...event, start: calendarInstant(event.date, event.time), end: calendarInstant(event.date, event.end),
}));
const budgetRows = [
  {name: 'Dagligvarer', group: 'variable', budget: 2400, spent: 1480, icon: 'shopping-cart', color: '#487d64'},
  {name: 'Mad ude', group: 'variable', budget: 850, spent: 430, icon: 'utensils', color: '#9b6f57'},
  {name: 'Transport', group: 'variable', budget: 650, spent: 520, icon: 'train', color: '#53779c'},
  {name: 'Bolig', group: 'fixed', budget: 6800, spent: 6800, icon: 'home', color: '#587586'},
  {name: 'Internet og mobil', group: 'fixed', budget: 420, spent: 320, icon: 'wifi', color: '#886fa2'},
];
const source = data => ({configured: true, data, fetchedAt: stamp, error: null, stale: false});
const integrations = {
  calendar: source({events: externalEvents, from: shift(today, -7), to: shift(today, 30),
    ignored: [], selectedCount: 4, lastSync: stamp, errors: []}),
  finance: source({
    months: [{month, categories: budgetRows.slice(0, 2)}],
    transactions: [
      {description: 'MENY', category: 'Dagligvarer', date: today, amount: 186.50},
      {description: 'Kvarterets Café', category: 'Mad ude', date: shift(today, -1), amount: 92},
      {description: 'REMA 1000', category: 'Dagligvarer', date: shift(today, -3), amount: 143.75},
    ].filter(transaction => transaction.date.startsWith(month)),
  }),
};
const stores = ['Netto', 'REMA 1000', 'Lidl', 'Bilka', 'Føtex', 'Nemlig', 'MENY', 'Spar', 'Min Købmand'];
const products = [
  {name: 'Havredrik', store: 'Lidl', pack: '1 l', price: 13, originalPrice: null, isOffer: false, validUntil: null},
  {name: 'Havregryn', store: 'REMA 1000', pack: '1 kg', price: 12, originalPrice: null, isOffer: false, validUntil: null},
  {name: 'Havredrik barista', store: 'Netto', pack: '1 l', price: 18, originalPrice: null, isOffer: false, validUntil: null},
];
const items = [
  {id: 'demo-item-1', name: 'Rugbrød', store: 'Netto', checked: false},
  {id: 'demo-item-2', name: 'Æg', store: 'REMA 1000', checked: false},
  {id: 'demo-item-3', name: 'Havredrik', store: 'Lidl', checked: false, offer: products[0]},
  {id: 'demo-item-4', name: 'Æbler', store: 'Netto', checked: true},
  {id: 'demo-item-5', name: 'Tomater', store: '', checked: false},
];

const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml'};
const api = {
  'GET status': {authenticated: true, configured: true, aiReady: true, audioReady: false, csrf: 'demo'},
  'GET state': {records},
  'GET integrations': integrations,
  'POST integrations-refresh': integrations,
  'GET budget': source({month, categories: budgetRows}),
  'POST budget': source({month, categories: budgetRows}),
  'GET shopping': {items, stores},
  'GET directions-settings': {settings: {automatic: false}, ready: false},
  'POST nudge': demoNudge,
};

async function handle(request, response) {
  const url = new URL(request.url, 'http://localhost');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'none'; connect-src 'self'; object-src 'none'");
  if (url.pathname === '/api.php') {
    const action = request.method + ' ' + url.searchParams.get('action');
    let body = api[action];
    if (action === 'POST shopping-products') {
      let raw = '';
      for await (const chunk of request) raw += chunk;
      const query = String(JSON.parse(raw).query || '').trim().toLowerCase();
      body = {configured: true, products: products.filter(product => query && product.name.toLowerCase().includes(query))};
    }
    response.writeHead(body ? 200 : 405, {'Content-Type': 'application/json; charset=utf-8'});
    response.end(JSON.stringify(body || {error: 'Demo med fiktive data. Ændringer gemmes ikke.'}));
    return;
  }
  const file = path.resolve(publicRoot, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  const contentType = mime[path.extname(file)];
  if (!file.startsWith(publicRoot + path.sep) || !contentType) {
    response.writeHead(404).end();
    return;
  }

  try {
    let content = await fs.readFile(file);
    if (file.endsWith('/index.html')) {
      content = content.toString().replace('<span>Lidt ad gangen</span></a>',
        '<span>Lidt ad gangen <small style="font-size:11px;font-weight:600;opacity:.65;margin-left:5px">Demo</small></span></a>');
    }
    if (file.endsWith('/style.css')) content = content.toString().replace(/^@import[^\n]*\n/, '');
    response.writeHead(200, {'Content-Type': contentType}).end(content);
  } catch {
    response.writeHead(404).end();
  }
}

http.createServer((request, response) => {
  handle(request, response).catch(() => {
    response.writeHead(400).end();
  });
}).listen(port, '127.0.0.1', () => console.log('Demo på http://127.0.0.1:' + port));
