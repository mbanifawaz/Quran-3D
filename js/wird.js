// The daily reading (wird): plans, places, counting, and the history. No interface here: see wird-ui.js.
// A plan belongs to a named reading, or to 'main' when no named reading is open. Everything stays on this device.
import * as store from './store.js';

export const LAST = 604, UNITS = { page: 0, rub: 1, nisf: 2, hizb: 4, juz: 8 };   // the value is in quarters of a hizb
const RUBS = 240, FULL = 20000, KEYS = ['plans', 'today', 'days', 'khatmas', 'fixed'];
let atlas, lengths = null;
export function init(a) {
  atlas = a;
  const goal = +store.get('goal');   // the daily pages of earlier versions become a plan
  if (goal > 0 && !store.get('plans').main) setPlan('main', { kind: 'amount', unit: 'page', n: goal }, store.get('page'));
  if (goal) store.set('goal', 0);
}

// ---------- days, as YYYY-MM-DD in the reader's own time ----------
const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (key, n) => { const d = dateOf(key); d.setDate(d.getDate() + n); return dayKey(d); };
export const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);

// ---------- plans ----------
export const plans = () => store.get('plans');
const save = (id, plan) => { const all = plans(); if (plan) all[id] = plan; else delete all[id]; store.set('plans', all); };
/** The last page of a day's portion that starts at plan.next. Pages that were read ahead do not count again. */
function portionEnd(plan, day) {
  const from = plan.next, ahead = new Set(plan.read);
  const reach = n => { let p = from - 1; while (n > 0 && p < LAST) if (!ahead.has(++p)) n--; return p; };
  if (plan.kind === 'khatma') {
    const days = daysBetween(day, plan.end) + 1;   // today included
    if (days > 0) plan.rate = Math.ceil((LAST - from + 1 - ahead.size) / days);   // a missed day is spread over the days left
    return reach(plan.rate ?? 20);                 // the date has passed: the last pace stays
  }
  if (plan.unit === 'page') return reach(plan.n);
  const rub = atlas.divisionOf('rubu_al_hizb', ...atlas.pageRange(from).first), page = k => k > RUBS ? LAST + 1 : atlas.rubuAlHizb(k).page;
  // Quarters often change inside a page. That page belongs to the day before, so the next day still starts at its quarter.
  const late = page(rub) < from - 1 && (page(rub + 1) - from) * 2 < page(rub + 1) - page(rub), next = rub + plan.n * UNITS[plan.unit] + (late ? 1 : 0);
  if (next > RUBS) return LAST;
  const at = atlas.rubuAlHizb(next), first = atlas.pageRange(at.page).first;
  return Math.max(from, first[0] === at.surah && first[1] === at.ayah ? at.page - 1 : at.page);
}
const portion = (plan, day) => { plan.read = plan.read.filter(p => p >= plan.next); plan.today = { day, from: plan.next, to: portionEnd(plan, day), done: false }; };
/** The plan with today's portion, made on the first look of the day. */
export function plan(id) {
  const p = plans()[id];
  if (!p) return null;
  if (!p.finished && p.today?.day !== dayKey()) { portion(p, dayKey()); save(id, p); }
  return p;
}
export function setPlan(id, { kind, unit = 'page', n = 1, end = null }, from) {
  const day = dayKey(), p = { kind, unit, n, end, started: day, first: from, next: from, read: [], mark: null, finished: null };
  portion(p, day); save(id, p); clock.clear();
  return p;
}
export const removePlan = id => save(id, null);
/** The pages a day that a choice comes to, for the line under it. */
export function pace({ kind, unit, n, end }, from) {
  if (kind === 'khatma') return Math.ceil((LAST - from + 1) / Math.max(1, daysBetween(dayKey(), end) + 1));
  return unit === 'page' ? n : Math.round(LAST / RUBS * n * UNITS[unit] * 10) / 10;
}
/** Pages of today's portion: {total, left}. */
export function progress(p) {
  const { from, to, done } = p.today, total = to - from + 1;
  if (done || p.finished) return { total, left: 0 };
  let left = 0;
  for (let n = Math.max(p.next, from); n <= to; n++) if (!p.read.includes(n)) left++;
  return { total, left };
}

// ---------- history ----------
export const days = () => store.get('days');
export const khatmas = () => store.get('khatmas');
function log(pages) {
  const day = dayKey(); let d = store.get('today');
  if (d.day !== day) d = { day, pages: [] };
  const fresh = pages.filter(p => !d.pages.includes(p));
  if (!fresh.length) return;
  d.pages.push(...fresh); store.set('today', d); store.set('days', { ...days(), [day]: d.pages.length });
}
export const readToday = () => { const d = store.get('today'); return d.day === dayKey() ? d.pages.length : 0; };

/** Remember everything of the wird. The returned function puts it back. */
export function snapshot() { const was = KEYS.map(k => [k, store.get(k)]); return () => { for (const [k, v] of was) store.set(k, v); clock.clear(); }; }

// ---------- reading ----------
/** Move the place over pages that were read. Returns 'khatma', 'done' when today's portion was finished by this, or null. */
function advance(id, p, name) {
  const was = p.today.done;
  while (p.read.includes(p.next)) p.next++;
  p.read = p.read.filter(n => n >= p.next);
  if (p.next > p.today.to) p.today.done = true;
  let khatma = false;
  if (p.next > LAST) {
    khatma = p.kind === 'khatma' || p.first === 1;
    if (khatma) store.set('khatmas', [{ name, from: p.started, to: dayKey() }, ...khatmas()]);
    if (p.kind === 'khatma') p.finished = dayKey(); else Object.assign(p, { next: 1, first: 1, started: dayKey(), read: [] });
  }
  if (p.mark && atlas.pageOf(...p.mark) !== p.next) p.mark = null;
  save(id, p);
  return khatma ? 'khatma' : p.today.done && !was ? 'done' : null;
}
/** A page was read. It moves the plan only when it is near its place, so looking something up elsewhere changes nothing. */
export function countPage(id, page, name = '') {
  log([page]); countFixed(page);
  const p = plan(id);
  if (!p || p.finished || page < p.next || p.read.includes(page)) return null;
  if (page !== p.next && page > p.today.to && page > Math.max(p.next - 1, ...p.read) + 2) return null;
  p.read.push(page);
  return advance(id, p, name);
}
/** "I finished today's wird": for a wird read elsewhere, such as in a printed mushaf. */
export function finishToday(id, name = '') {
  const p = plan(id), pages = [];
  for (let n = p.next; n <= p.today.to; n++) if (!p.read.includes(n)) pages.push(n);
  log(pages); p.read.push(...pages);
  return advance(id, p, name);
}
/** "I stopped here": the last ayah that was read. */
export function stopAt(id, s, a, name = '') {
  const p = plan(id), page = atlas.pageOf(s, a), last = atlas.pageRange(page).last, end = last[0] === s && last[1] === a, next = end ? page + 1 : page;
  const near = next >= p.next && next <= p.today.to + 41;
  if (near) { const pages = []; for (let n = p.next; n < next; n++) pages.push(n); log(pages); p.read.push(...pages); } else {
    p.next = Math.min(next, LAST); p.read = [];
    if (next < p.today.from || next > p.today.to + 1) portion(p, dayKey()); else p.today.done = next > p.today.to;
  }
  p.mark = end ? null : [s, a];
  clock.clear();
  return advance(id, p, name);
}

// ---------- the reading clock ----------
/** How long a page must stay open, in ms: about 20 seconds for a full page, less for the short ones. */
export function setLengths(ayahs) {
  const sum = new Array(LAST + 1).fill(0);
  for (const r of ayahs) sum[r[2]] += r[4].length;
  const middle = [...sum].sort((a, b) => a - b)[LAST >> 1];
  lengths = sum.map(n => Math.min(FULL, Math.max(6000, FULL * n / middle)));
}
export const needed = page => lengths?.[page] ?? FULL;
const clock = new Map(); let clockDay = '';
/** Time passed with these pages in view. Two open pages are counted one after the other. Returns the page that is now read, or 0. */
export function tick(id, pages, ms) {
  if (clockDay !== dayKey()) { clock.clear(); clockDay = dayKey(); }
  const page = pages.find(p => (clock.get(`${id}:${p}`) ?? 0) < needed(p));
  if (!page) return 0;
  const key = `${id}:${page}`, now = (clock.get(key) ?? 0) + ms; clock.set(key, now);
  return now >= needed(page) ? page : 0;
}

// ---------- al-Kahf on Friday and al-Mulk at night ----------
export const FIXED = { kahf: 18, mulk: 67 };
export const pagesOf = s => { const from = atlas.surah(s).page, to = atlas.pageOf(s, atlas.surah(s).ayahCount); return Array.from({ length: to - from + 1 }, (_, i) => from + i); };
/** The Friday or the night it is time for, or null. Sunset differs by place, so 18:00 stands for it. A night lasts until 5 in the morning. */
export function fixedTime(name, now = new Date()) {
  const h = now.getHours(), today = dayKey(now), day = now.getDay();
  if (name === 'kahf') return day === 4 && h >= 18 ? addDays(today, 1) : day === 5 && h < 18 ? today : null;
  return h >= 18 ? today : h < 5 ? addDays(today, -1) : null;
}
export const fixed = name => store.get('fixed')[name] ?? { on: false };
export function setFixed(name, on) { store.set('fixed', { ...store.get('fixed'), [name]: { ...fixed(name), on } }); }
/** Pages of it still to read now, or null when it is off or not its time. */
export function fixedLeft(name) {
  const f = fixed(name), time = fixedTime(name);
  return f.on && time ? pagesOf(FIXED[name]).filter(p => f.time !== time || !f.pages.includes(p)) : null;
}
function countFixed(page) {
  for (const name of Object.keys(FIXED)) if (fixedLeft(name)?.includes(page)) {
    const f = fixed(name), time = fixedTime(name);
    store.set('fixed', { ...store.get('fixed'), [name]: { ...f, time, pages: [...f.time === time ? f.pages : [], page] } });
  }
}

// ---------- a reminder in the reader's own calendar ----------
const stamp = (day, time) => day.replaceAll('-', '') + 'T' + time.replace(':', '') + '00';
const later = (day, time) => { const d = dateOf(day), [h, m] = time.split(':').map(Number); d.setHours(h, m + 15); return [dayKey(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`]; };
const firstDay = time => { const now = new Date(); return addDays(dayKey(now), time > `${pad(now.getHours())}:${pad(now.getMinutes())}` ? 0 : 1); };
export function googleLink(time, title, details) {
  const day = firstDay(time), q = new URLSearchParams({ action: 'TEMPLATE', text: title, details, dates: `${stamp(day, time)}/${stamp(...later(day, time))}`, recur: 'RRULE:FREQ=DAILY' });
  return 'https://calendar.google.com/calendar/render?' + q;
}
/** An iCalendar file (RFC 5545): one event a day, at the same time wherever the reader is. */
export function calendarFile(time, title, details) {
  const day = firstDay(time), text = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
  // Lines longer than 75 bytes are folded.
  const fold = line => { let out = '', size = 0; for (const c of line) { const n = new TextEncoder().encode(c).length; if (size + n > 73) { out += '\r\n '; size = 1; } out += c; size += n; } return out; };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quran 3D//Wird//AR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:wird@quran-3d',
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `SEQUENCE:${Math.floor(Date.now() / 60000) % 1e9}`, `DTSTART:${stamp(day, time)}`, `DTEND:${stamp(...later(day, time))}`, 'RRULE:FREQ=DAILY',
    `SUMMARY:${text(title)}`, `DESCRIPTION:${text(details)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', `DESCRIPTION:${text(title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
